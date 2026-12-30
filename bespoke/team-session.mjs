// One browser can hold several teams over a week, but it keeps a single pending Send.
// That Send belongs to the lesson and team that made it: any other team session sees
// none, so its Send and note controls are never stuck on another team's request.
export function pendingForSession(pending, session) {
  if (!pending || typeof pending !== 'object' || !session) return null;
  return pending.lessonId === session.lessonId && Boolean(session.ownerId) && pending.ownerId === session.ownerId ? pending : null;
}

// Some managed browsers permit overwriting a value even when removal fails.
// Report a failure when we cannot confirm that the private value is gone.
export function forgetStored(storage, key) {
  try {
    storage.removeItem(key);
    if (!storage.getItem(key)) return true;
  } catch { /* Try clearing just this value. */ }
  try {
    storage.setItem(key, '');
    return !storage.getItem(key);
  } catch { return false; }
}

// Older code can run for days in another tab. Import once and never use the
// old keys for access or for subsequent edits. Copy first so a full browser
// cannot destroy the only recovery copy. A refused migration fails closed.
export const legacyKeys = ['bespoke-draft-v2', 'bespoke-previous-draft-v2',
  'bespoke-pending-submission-v2', 'bespoke-team-session-v2'];
export function migrateEditor(storage) {
  const marker = 'bespoke-editor-migrated-v3';
  if (storage.getItem(marker)) {
    // The retired page may have written its old access code while all
    // current tabs were closed. Never reuse it or disturb a recovery draft.
    for (const key of legacyKeys.slice(2)) if (storage.getItem(key)) forgetStored(storage, key);
    return;
  }
  const [draft, backup, pending, session] = legacyKeys.map(k => storage.getItem(k));
  if (!draft && !backup && !pending && !session) return;
  const previous = session ? JSON.parse(session) : null;
  const copy = (i, value) => {
    const key = legacyKeys[i].replace(/v2$/, 'v3');
    if (value && !storage.getItem(key)) storage.setItem(key, value);
  };
  function protect(raw) {
    if (!raw) return null;
    const value = JSON.parse(raw);
    delete value.editCode;
    if (previous?.lessonId === value.lessonId) value.teamDraft = true;
    return JSON.stringify(value);
  }
  copy(0, protect(draft));
  copy(1, protect(backup));
  if (pending) {
    const {lessonId, expectedRevision, mutationId, submissionId, sentAt, stage} = JSON.parse(pending);
    if (lessonId && stage !== 'failed') copy(2, JSON.stringify({
      lessonId, expectedRevision, mutationId, submissionId, sentAt, stage: 'request', legacy: true
    }));
  }
  storage.setItem(marker, '1');
  for (const key of legacyKeys) forgetStored(storage, key);
}
