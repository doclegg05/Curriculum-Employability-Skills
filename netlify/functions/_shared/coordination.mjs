// Site-wide across function instances and deploys. Never fall back to process memory.
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';

export async function serviceStore() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({ name: 'bespoke-handoff-v1', consistency: 'strong' });
}

const SESSION_MS = 12 * 60 * 60 * 1000;
const sessionKey = (lesson, token) => 'sessions/' + lesson + '/' + createHash('sha256').update(token).digest('hex');
export const tokenFormat = token => typeof token === 'string' && /^[0-9a-f]{64}$/.test(token);

// A stable, non-authorizing owner for pending receipts. Code rotation invalidates
// existing sessions. Neither the team code nor a usable bearer is stored here.
export function teamOwner(key, lesson, accessHash) {
  return createHmac('sha256', key).update('bespoke-session-v1:' + lesson + ':' + accessHash).digest('hex');
}

export async function issueSession(store, lesson, ownerId) {
  const sessionToken = randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_MS;
  const { modified } = await store.setJSON(sessionKey(lesson, sessionToken), { ownerId, expiresAt }, { onlyIfNew: true });
  if (!modified) throw new Error('Session unavailable');
  return { sessionToken, ownerId, expiresAt };
}

export async function sessionActive(store, lesson, token, ownerId) {
  const record = await store.get(sessionKey(lesson, token), { type: 'json', consistency: 'strong' });
  return record?.ownerId === ownerId && Number.isFinite(record.expiresAt) && record.expiresAt > Date.now();
}

export async function revokeSession(store, lesson, token) {
  await store.delete(sessionKey(lesson, token));
}

const pending = (submissionId, runId) => ({ submissionId, status: 'processing', ...(runId ? {runId} : {}) });

// Snapshot the reservation BEFORE checking GitHub. A stale observer can never
// replace a newer attempt. A missing run or a lost reply does not release a claim.
export async function review({ store, github, lessonId, receipt, runId, selection, status, authorized }) {
  const key = 'reviews/' + lessonId + '/' + receipt;
  const prior = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
  const claim = prior?.data;
  const observed = await status(github, lessonId, receipt, claim?.runId || runId);
  if (observed.status === 'received') return observed;
  if (prior) {
    if (!prior.etag || !claim?.attempt) throw new Error('Invalid review reservation');
    // A retry may still see the failed run it replaced. Never treat it as
    // evidence that the replacement failed or dispatch a third job.
    if (!observed.runId || observed.runId <= claim.after || (claim.runId && observed.runId < claim.runId)) {
      return pending(receipt, claim.runId);
    }
  }
  if (!selection || (observed.runId && observed.status !== 'failed')) return observed;
  if (!await authorized()) return null;
  const record = { attempt: randomUUID(), after: observed.runId || 0, started: Date.now() };
  const condition = prior ? { onlyIfMatch: prior.etag } : { onlyIfNew: true };
  const won = await store.setJSON(key, record, condition);
  if (won.modified !== true) return pending(receipt);
  // Record exactly which run belongs to this attempt. The reservation must
  // survive a timeout, malformed acknowledgement or failed metadata write.
  const run = await github.dispatchSpokeSignal(JSON.stringify(selection), lessonId, receipt);
  if (won.etag && run?.id) {
    await store.setJSON(key, { ...record, runId: run.id }, { onlyIfMatch: won.etag });
  }
  return pending(receipt, run?.id);
}
