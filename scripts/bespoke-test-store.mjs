// Test and loopback preview only. The hosted function never imports this adapter.
import { randomUUID } from 'node:crypto';
import { handleAction } from '../netlify/functions/bespoke-handoff.mjs';

export function memoryStore(entries = new Map()) {
  return {
    async get(key) { return structuredClone(entries.get(key)?.data ?? null); },
    async getWithMetadata(key) { return structuredClone(entries.get(key) ?? null); },
    async delete(key) { entries.delete(key); },
    async setJSON(key, data, { onlyIfNew, onlyIfMatch }) {
      if (onlyIfNew ? entries.has(key) : !onlyIfMatch || entries.get(key)?.etag !== onlyIfMatch) return { modified: false };
      const etag = randomUUID();
      entries.set(key, { etag, data: structuredClone(data) });
      return { modified: true, etag };
    }
  };
}

// Older fixture builders supply the synthetic code. Exercise the real code exchange
// before using their payloads, without making code-only writes a service feature.
const stores = new WeakMap();
export async function asTestEditor(body, context) {
  if (!stores.has(context.github)) stores.set(context.github, memoryStore());
  const deps = { store: stores.get(context.github), ...context };
  const { lessonId, editCode, ...fields } = body;
  const opened = await handleAction({ action: 'open', lessonId, editCode, startSession: true }, deps);
  if (!opened.body.ok || body.action === 'open') return opened;
  if (!opened.body.sessionToken) return handleAction(body, deps);
  return handleAction({ ...fields, lessonId, sessionToken: opened.body.sessionToken }, deps);
}
