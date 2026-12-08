/**
 * McpClientPool.ensureConnected: single-source connect/reconnect semantics —
 * connect once, no-op on unchanged config, reconnect on credential change,
 * and the local-MCP gate for stdio configs (same gate sync() applies).
 */

import { describe, test, expect } from 'bun:test';
import { resolve } from 'node:path';
import type { Tool } from '@earendil-works/pi-mcp';
import { McpClientPool } from '../mcp-pool.ts';
import type { McpClientConfig, PoolClient } from '../client.ts';
import type { AgentMcpServerConfig } from '../../agent/backend/types.ts';

class TestPool extends McpClientPool {
  connectCalls: Array<{ slug: string; config: McpClientConfig }> = [];
  closedSlugs: string[] = [];

  protected override createRemoteClient(slug: string, config: McpClientConfig): PoolClient {
    this.connectCalls.push({ slug, config });
    const self = this;
    const fake: PoolClient = {
      listTools: async () => [],
      callTool: async () => ({ content: [] }),
      close: async () => { self.closedSlugs.push(slug); },
    };
    return fake;
  }
}

function httpConfig(token: string): AgentMcpServerConfig {
  return { type: 'http', url: 'https://mcp.example.test/mcp', headers: { Authorization: `Bearer ${token}` } };
}

describe('McpClientPool.ensureConnected', () => {
  test('connects an absent source once', async () => {
    const pool = new TestPool();
    await pool.ensureConnected('craft', httpConfig('a'));
    expect(pool.connectCalls.length).toBe(1);
    expect(pool.isConnected('craft')).toBe(true);
  });

  test('is a no-op when already connected with an unchanged config', async () => {
    const pool = new TestPool();
    await pool.ensureConnected('craft', httpConfig('a'));
    await pool.ensureConnected('craft', httpConfig('a'));
    expect(pool.connectCalls.length).toBe(1);
    expect(pool.closedSlugs).toEqual([]);
  });

  test('reconnects when the auth header changed (token refresh)', async () => {
    const pool = new TestPool();
    await pool.ensureConnected('craft', httpConfig('a'));
    await pool.ensureConnected('craft', httpConfig('b'));
    expect(pool.connectCalls.length).toBe(2);
    expect(pool.closedSlugs).toEqual(['craft']);
    expect(pool.isConnected('craft')).toBe(true);
  });

  test('does not touch other pool members', async () => {
    const pool = new TestPool();
    await pool.ensureConnected('one', httpConfig('a'));
    await pool.ensureConnected('two', httpConfig('x'));
    await pool.ensureConnected('one', httpConfig('b')); // reconnect 'one' only
    expect(pool.isConnected('two')).toBe(true);
    expect(pool.closedSlugs).toEqual(['one']);
  });

  test('refuses stdio configs when local MCP is disabled for the workspace', async () => {
    const prev = process.env.PHANERIS_LOCAL_MCP_ENABLED;
    process.env.PHANERIS_LOCAL_MCP_ENABLED = 'false';
    try {
      const pool = new TestPool({ workspaceRootPath: '/tmp/ws-does-not-exist' });
      const stdio: AgentMcpServerConfig = { type: 'stdio', command: 'echo', args: [] };
      await expect(pool.ensureConnected('local', stdio)).rejects.toThrow(/Local MCP is disabled/);
      expect(pool.connectCalls.length).toBe(0);
    } finally {
      if (prev === undefined) delete process.env.PHANERIS_LOCAL_MCP_ENABLED;
      else process.env.PHANERIS_LOCAL_MCP_ENABLED = prev;
    }
  });
});

const sourceTools: Tool[] = [
  { name: 'get_record', inputSchema: { type: 'object' } },
  { name: 'update_record', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  { name: 'process_record', inputSchema: { type: 'object' } },
];

class SourceCallPool extends McpClientPool {
  constructor(workspaceRootPath: string, private readonly call: PoolClient['callTool']) {
    super({ workspaceRootPath });
  }

  protected override createRemoteClient(): PoolClient {
    return { listTools: async () => sourceTools, callTool: this.call, close: async () => {} };
  }
}

describe('McpClientPool source calls across sessions', () => {
  test('shares queries and queues writes or unknown effects fairly on the same source', async () => {
    const workspace = resolve('source-call-fixture');
    const firstRead = Promise.withResolvers<void>();
    const write = Promise.withResolvers<void>();
    const unknown = Promise.withResolvers<void>();
    const gates = new Map([['first', firstRead], ['write', write], ['unknown', unknown]]);
    const started: string[] = [];
    const call: PoolClient['callTool'] = async (_name, args) => {
      const id = String(args.id);
      started.push(id);
      await gates.get(id)?.promise;
      if (id === 'unknown') throw new Error('fixture failure');
      return { content: [{ type: 'text', text: id }] };
    };
    const a = new SourceCallPool(workspace, call);
    const b = new SourceCallPool(workspace, call);
    const otherWorkspace = new SourceCallPool(resolve('other-source-call-fixture'), call);
    await Promise.all([a, b, otherWorkspace].map(pool => pool.connect('records', httpConfig('a'))));
    await b.connect('other', httpConfig('b'));
    const first = a.callTool('mcp__records__get_record', { id: 'first' });
    const second = b.callTool('mcp__records__get_record', { id: 'second' });
    const pending = [first, second];
    try {
      await Bun.sleep(0);
      expect(started).toEqual(['first', 'second']);

      const writer = b.callTool('mcp__records__update_record', { id: 'write' });
      const uncertain = a.callTool('mcp__records__process_record', { id: 'unknown' });
      const last = b.callTool('mcp__records__get_record', { id: 'last' });
      const differentSource = b.callTool('mcp__other__update_record', { id: 'other source' });
      const differentWorkspace = otherWorkspace.callTool('mcp__records__update_record', { id: 'other workspace' });
      pending.push(writer, uncertain, last, differentSource, differentWorkspace);
      await Bun.sleep(0);
      expect(started).toEqual(['first', 'second', 'other source', 'other workspace']);

      firstRead.resolve();
      await first;
      await Bun.sleep(0);
      expect(started.at(-1)).toBe('write');

      write.resolve();
      expect((await writer).isError).toBe(false);
      await Bun.sleep(0);
      expect(started.at(-1)).toBe('unknown');

      unknown.resolve();
      expect(await uncertain).toMatchObject({ isError: true, content: expect.stringContaining('fixture failure') });
      expect(await last).toMatchObject({ isError: false, content: 'last' });
      expect(started.slice(-3)).toEqual(['write', 'unknown', 'last']);
    } finally {
      for (const gate of gates.values()) gate.resolve();
      await Promise.allSettled(pending);
      await Promise.all([a, b, otherWorkspace].map(pool => pool.disconnectAll()));
    }
  });

  test('skips cancelled calls and calls queued on a replaced connection', async () => {
    const workspace = resolve('source-call-cancellation-fixture');
    const releaseWrite = Promise.withResolvers<void>();
    const started: string[] = [];
    const call: PoolClient['callTool'] = async (_name, args) => {
      const id = String(args.id);
      started.push(id);
      if (id === 'write') await releaseWrite.promise;
      return { content: [{ type: 'text', text: id }] };
    };
    const a = new SourceCallPool(workspace, call);
    const b = new SourceCallPool(workspace, call);
    await Promise.all([a, b].map(pool => pool.connect('records', httpConfig('a'))));
    const writer = a.callTool('mcp__records__update_record', { id: 'write' });
    const controller = new AbortController();
    const cancelled = b.callTool('mcp__records__get_record', { id: 'cancelled' }, { signal: controller.signal });
    const stale = b.callTool('mcp__records__get_record', { id: 'stale' });
    try {
      controller.abort(new Error('fixture cancellation'));
      expect(await cancelled).toMatchObject({ isError: true, content: expect.stringContaining('fixture cancellation') });
      await b.ensureConnected('records', httpConfig('b'));
      expect(started).toEqual(['write']);

      releaseWrite.resolve();
      expect(await stale).toMatchObject({ isError: true, content: expect.stringContaining('connection changed') });
      const fresh = await b.callTool('mcp__records__get_record', { id: 'fresh' });
      expect(fresh).toMatchObject({ isError: false, content: 'fresh' });
      expect(started).toEqual(['write', 'fresh']);
    } finally {
      releaseWrite.resolve();
      await Promise.allSettled([writer, cancelled, stale]);
      await Promise.all([a, b].map(pool => pool.disconnectAll()));
    }
  });
});
