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

export const legacyKeys = ['bespoke-draft-v2', 'bespoke-previous-draft-v2',
  'bespoke-pending-submission-v2', 'bespoke-team-session-v2'];
const wizardSession = 'bespoke-team-session-v1';
const wizardPending = 'bespoke-pending-submission-v1';
const wizardKeys = [wizardSession, 'bespoke-draft-v1', 'bespoke-previous-draft-v1', wizardPending];
const builderKeys = legacyKeys.map(key => key.replace(/v2$/, 'v3'));
const migrationMarker = 'bespoke-editor-migrated-v3';
const confirmedPrefix = 'bespoke-confirmed-review-v3:';
const receiptKeys = (storage, ...prefixes) => Object.keys(storage).filter(key => prefixes.some(prefix => key.startsWith(prefix)));
export const LEAVE_PROMPT = 'Leave both BeSpoke editors on this browser? This clears remembered access, drafts, recovery copies, local receipts and pending review checks in the builder and original wizard. Shared designs stay saved. Download any backups you need first.';
export const CODE_CLEANUP_WARNING = 'This browser could not check for an earlier team code. Keep your work private and clear site data before sharing the computer.';

// A confirmation can outlive its token. Keep only a reference, never a copy
// of the design, review notes or contact information in this separate record.
function confirmationKey(session) {
  if (typeof session?.lessonId !== 'string' || !session.lessonId ||
      typeof session.ownerId !== 'string' || !/^[0-9a-f]{64}$/.test(session.ownerId)) return null;
  return confirmedPrefix + session.lessonId + ':' + session.ownerId;
}

function reviewReference(receipt) {
  if (typeof receipt?.submissionId !== 'string' || !/^\d{4}-\d{2}-\d{2}-[0-9a-f]{16}$/.test(receipt.submissionId) ||
      typeof receipt.receivedAt !== 'string' || !Number.isFinite(Date.parse(receipt.receivedAt))) return null;
  return {submissionId: receipt.submissionId, receivedAt: receipt.receivedAt};
}

export function confirmedReview(browser, session) {
  const key = confirmationKey(session);
  try { return key && reviewReference(JSON.parse(browser.localStorage.getItem(key))); }
  catch { return null; }
}

export function keepConfirmedReview(browser, session) {
  const key = confirmationKey(session), receipt = reviewReference(session?.lastReceipt);
  if (!key || !receipt) return;
  try { browser.localStorage.setItem(key, JSON.stringify(receipt)); }
  catch { /* A blocked store must never prevent session removal. */ }
}

// A previous release can still be writing in another tab.
export function wizardCodeWritten(event) {
  return Boolean(event.newValue?.includes('"editCode"') &&
    (wizardKeys.includes(event.key) || event.key?.startsWith(wizardPending + ':')));
}

// The original wizard used a browser-wide receipt before it used one per
// lesson. Keep the review and recovery information, never the reusable code.
export function retireWizardCodes(browser) {
  let clean = true;
  try {
    const storage = browser.localStorage;
    const keys = [...wizardKeys];
    try { keys.push(...receiptKeys(storage, wizardPending + ':')); } catch { clean = false; }
    for (const key of keys) {
      try {
        const raw = storage.getItem(key);
        if (!raw) continue;
        const saved = JSON.parse(raw);
        if (!saved || !Object.hasOwn(saved, 'editCode')) continue;
        if (key === wizardSession) {
          if (!forgetStored(storage, key)) clean = false;
        } else {
          delete saved.editCode;
          storage.setItem(key, JSON.stringify(saved));
        }
      } catch { clean = false; }
    }
  } catch { clean = false; }
  try {
    for (const key of ['bespoke-lead-code', 'bespoke-lead-ok']) {
      if (browser.sessionStorage.getItem(key) && !forgetStored(browser.sessionStorage, key)) clean = false;
    }
  } catch { /* Tab storage is unavailable. */ }
  return clean;
}

// Leave applies to this browser, including the other editor. Capture only
// issued sessions before clearing storage, never codes or another device's access.
export function clearBrowserEditors(browser, active) {
  const sessions = new Map();
  function remember(session) {
    if (typeof session?.lessonId !== 'string' || typeof session.sessionToken !== 'string' ||
        !/^[0-9a-f]{64}$/.test(session.sessionToken)) return;
    const {lessonId, sessionToken} = session;
    sessions.set(lessonId + ':' + sessionToken, {lessonId, sessionToken});
  }
  remember(active);
  let cleared = true;
  try {
    const storage = browser.localStorage;
    for (const key of [wizardSession, 'bespoke-team-session-v3']) {
      try { remember(JSON.parse(storage.getItem(key) || 'null')); }
      catch { cleared = false; }
    }
    const keys = [...wizardKeys, ...legacyKeys, ...builderKeys];
    try { keys.push(...receiptKeys(storage, wizardPending + ':', confirmedPrefix)); }
    catch { cleared = false; }
    // A refused removal must not prevent clearing the remaining private data.
    for (const key of keys) if (!forgetStored(storage, key)) cleared = false;
    storage.setItem(migrationMarker, '1');
  } catch { cleared = false; }
  return {cleared, sessions: [...sessions.values()]};
}

export async function revokeEditorSessions(sessions, request) {
  const results = await Promise.allSettled(sessions.map(async access => request('leave', access)));
  return results.every(({status, value}) => status === 'fulfilled' && value?.ok === true && value.left === true);
}

// Older code can run for days in another tab. Import once and never use the
// old keys for access or for subsequent edits. Copy first so a full browser
// cannot destroy the only recovery copy. A refused migration fails closed.
export function migrateEditor(storage) {
  if (storage.getItem(migrationMarker)) {
    // The retired page may have written its old access code while all
    // current tabs were closed. Never reuse it or disturb a recovery draft.
    for (const key of legacyKeys.slice(2)) if (storage.getItem(key)) forgetStored(storage, key);
    return;
  }
  const [draft, backup, pending, session] = legacyKeys.map(k => storage.getItem(k));
  if (!draft && !backup && !pending && !session) return;
  const previous = session ? JSON.parse(session) : null;
  const copy = (i, value) => {
    const key = builderKeys[i];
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
  storage.setItem(migrationMarker, '1');
  for (const key of legacyKeys) forgetStored(storage, key);
}
