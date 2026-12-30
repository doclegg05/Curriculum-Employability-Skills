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
const refused = submissionId => ({ submissionId, status: 'failed',
  message: 'The review service refused the request. Your saved design is safe. Ask Britt to check access before sending again.' });

// Snapshot the reservation BEFORE checking GitHub. A stale observer can never
// replace a newer attempt. A missing run or a lost reply does not release a claim.
export async function review({ store, github, lessonId, receipt, runId, selection, status, authorized }) {
  const key = 'reviews/' + lessonId + '/' + receipt;
  const reservation = () => store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
  const prior = await reservation();
  const claim = prior?.data;
  let observed = await status(github, lessonId, receipt, claim?.runId || runId);
  if (observed.status === 'received') return observed;
  if (!selection && prior === null && !runId && !observed.runId && observed.status === 'processing') {
    // The request may have stopped before it reached the service. A concurrent
    // Send could also have reserved it while we were looking up the workflow.
    const current = await reservation();
    if (current !== null) return pending(receipt, current?.data?.runId);
    return { submissionId: receipt, status: 'failed', reason: 'unreserved',
      message: 'No review request was found for this saved design. Choose Send to Britt to try again.' };
  }
  if (prior) {
    if (!prior.etag || !claim?.attempt) throw new Error('Invalid review reservation');
    // A retry may still see the failed run it replaced. Never treat it as
    // evidence that the replacement failed or dispatch a third job.
    if (!observed.runId || observed.runId <= claim.after || (claim.runId && observed.runId < claim.runId)) {
      if (claim.rejected !== true) return pending(receipt, claim.runId);
      observed = refused(receipt);
    }
  }
  if (!selection || (observed.runId && observed.status !== 'failed')) return observed;
  if (!await authorized()) return null;
  const record = { attempt: randomUUID(), after: observed.runId || claim?.after || 0, started: Date.now() };
  const condition = prior ? { onlyIfMatch: prior.etag } : { onlyIfNew: true };
  const won = await store.setJSON(key, record, condition);
  if (won.modified !== true) return pending(receipt);
  // Record exactly which run belongs to this attempt. The reservation must
  // survive a timeout, malformed acknowledgement or failed metadata write.
  let run;
  try {
    run = await github.dispatchSpokeSignal(JSON.stringify(selection), lessonId, receipt);
  } catch (error) {
    if (error.ambiguous || !(error.status >= 400 && error.status < 500) || error.status === 408) throw error;
    // Peers may already be polling this attempt. Mark only our version failed
    // so they can retry, without deleting a newer reservation or its run ID.
    let etag = won.etag;
    if (!etag) {
      const current = await reservation();
      if (current?.data?.attempt !== record.attempt) return pending(receipt);
      etag = current.etag;
    }
    if (!etag) throw error;
    const updated = await store.setJSON(key, { ...record, rejected: true }, { onlyIfMatch: etag });
    return updated.modified === true ? refused(receipt) : pending(receipt);
  }
  if (won.etag && run?.id) {
    await store.setJSON(key, { ...record, runId: run.id }, { onlyIfMatch: won.etag });
  }
  return pending(receipt, run?.id);
}
