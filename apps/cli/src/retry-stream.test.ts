import { describe, expect, it, spyOn } from 'bun:test'
import type { CliRpcClient } from './client.ts'
import { parseArgs, sendAndStream } from './index.ts'

async function run(events: Record<string, unknown>[], format?: string) {
  let listener: (event: unknown) => void = () => {}
  const client = {
    isConnected: true,
    on: (_channel: string, callback: typeof listener) => { listener = callback; return () => {} },
    invoke: async () => {
      listener({ type: 'input_started', sessionId: 'test', inputMessageIds: ['fixture-input'] })
      for (const event of events) listener(event.type === 'complete'
        ? { type: 'input_settled', sessionId: 'test', inputMessageIds: ['fixture-input'],
          reason: events.some(item => item.type === 'typed_error') ? 'error' : 'complete',
          ...(event.turnResult ? { turnResult: event.turnResult } : {}) }
        : { sessionId: 'test', ...event })
      return { accepted: true, messageId: 'fixture-input' }
    },
  } as unknown as CliRpcClient
  const output: string[] = []
  const errors: string[] = []
  const stdout = spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { output.push(String(chunk)); return true })
  const stderr = spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => { errors.push(String(chunk)); return true })
  try {
    const args = parseArgs(['bun', 'index.ts', ...(format ? ['--output-format', format] : []), 'send', 'test', 'hello'])
    const code = await sendAndStream(client, 'test', 'hello', args)
    return { code, output: output.join(''), errors: errors.join('') }
  } finally {
    stdout.mockRestore()
    stderr.mockRestore()
  }
}

describe('CLI retry streaming', () => {
  const events = [
    { type: 'text_delta', delta: 'Failed partial', turnId: 'old' },
    { type: 'text_discard', turnId: 'old' },
    { type: 'retry', phase: 'backoff', message: 'Retrying in 2s...' },
    { type: 'retry', phase: 'active' },
    { type: 'text_delta', delta: 'Recovered answer', turnId: 'new' },
    { type: 'complete' },
  ]

  it('delimits irreversible partial output instead of fusing it into the retried answer', async () => {
    const result = await run(events)
    expect(result.code).toBe(0)
    expect(result.output).toContain('Failed partial\n[incomplete response discarded]\n[Retrying in 2s...]\nRecovered answer')
    expect(result.output).not.toContain('Failed partialRecovered answer')
  })

  it('keeps stream-json events verbatim without inserting plain-text markers', async () => {
    const result = await run(events, 'stream-json')
    expect(result.code).toBe(0)
    expect(result.output.trim().split('\n').map(line => JSON.parse(line))).toEqual([
      ...events.slice(0, -1).map(event => ({ sessionId: 'test', ...event })),
      { type: 'complete', sessionId: 'test', inputMessageIds: ['fixture-input'], reason: 'complete' },
    ])
  })

  it('prints the Host reply when no stream text arrived, and describes a progress-only run separately', async () => {
    const reply = await run([{ type: 'complete', turnResult: { reason: 'complete', final: { messageId: 'final', text: 'Confirmed' } } }])
    expect(reply.output).toBe('Confirmed\n')
    const progress = await run([{ type: 'complete', turnResult: { reason: 'complete', recentProgressMessageId: 'progress' } }])
    expect(progress.output).toBe('\n')
    expect(progress.errors).toContain('Run finished without a final reply.')
  })

  it('returns a failure exit code for typed retry exhaustion errors', async () => {
    const result = await run([
      { type: 'retry', phase: 'end' },
      { type: 'typed_error', error: { title: 'Connection Error', message: 'Request failed' } },
      { type: 'complete' },
    ])
    expect(result.code).toBe(1)
    expect(result.errors).toContain('Connection Error: Request failed')
  })
})
