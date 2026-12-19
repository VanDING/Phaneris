import type { Message, StoredMessage } from './message.ts';

/**
 * Convert runtime Message to StoredMessage for persistence.
 *
 * Excludes transient runtime-only fields:
 * - isStreaming
 * - isPending
 */
export function messageToStored(msg: Message): StoredMessage {
  const { role, isStreaming, isPending, ...rest } = msg;
  return { ...rest, type: role } as StoredMessage;
}

const storedRoles = new Set(['user', 'assistant', 'tool', 'error', 'status', 'info', 'warning', 'plan', 'auth-request']);

export function isStoredMessage(value: unknown): value is StoredMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<StoredMessage>;
  return typeof message.id === 'string' && !!message.id && typeof message.content === 'string'
    && typeof message.type === 'string' && storedRoles.has(message.type) && Number.isFinite(message.timestamp);
}

export function storedToMessage(stored: StoredMessage): Message {
  if (!isStoredMessage(stored)) throw new Error('Malformed session message');
  const { type, ...rest } = stored;
  return { ...rest, role: type } as Message;
}
