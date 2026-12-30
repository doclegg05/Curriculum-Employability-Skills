import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearBrowserEditors, confirmedReview, keepConfirmedReview, legacyKeys, migrateEditor,
  pendingForSession, retireWizardCodes, revokeEditorSessions
} from '../bespoke/team-session.mjs';

const pending = { stage: 'receipt', lessonId: 'money-management', ownerId: 'K7QX-M3PD', submissionId: 'sub-1' };

test('a pending Send shows for the team that sent it', () => {
  assert.equal(pendingForSession(pending, { lessonId: 'money-management', ownerId: 'K7QX-M3PD' }), pending);
});

test('another lesson in the same browser sees no pending Send', () => {
  assert.equal(pendingForSession(pending, { lessonId: 'goal-setting', ownerId: 'K7QX-M3PD' }), null);
});

test('another code for the same lesson sees no pending Send', () => {
  assert.equal(pendingForSession(pending, { lessonId: 'money-management', ownerId: 'R4TW-9HNC' }), null);
});

test('with no team session, or no pending Send, there is nothing to show', () => {
  assert.equal(pendingForSession(pending, null), null);
  assert.equal(pendingForSession(null, { lessonId: 'money-management', ownerId: 'K7QX-M3PD' }), null);
  assert.equal(pendingForSession('not an object', { lessonId: 'money-management', ownerId: 'K7QX-M3PD' }), null);
});

test('one-time upgrade keeps a private draft and status check but never imports access from an old tab', () => {
  const lessonId = 'money-management';
  const old = JSON.stringify({lessonId, editCode:'PREV-CODE', teamName:'Practice'});
  const items = new Map(legacyKeys.map(k => [k,old]));
  const storage = {getItem:k=>items.get(k), setItem:(k,v)=>items.set(k,v), removeItem:k=>items.delete(k)};
  migrateEditor(storage);
  assert.ok(!JSON.stringify([...items]).includes('PREV-CODE'));
  assert.equal(items.has('bespoke-team-session-v3'),false);
  for (const key of legacyKeys.slice(0,2)) {
    const newer = JSON.parse(items.get(key.replace(/v2$/, 'v3')));
    assert.equal(newer.teamDraft,true);
    assert.equal(newer.teamName,'Practice');
  }
  assert.equal(JSON.parse(items.get('bespoke-pending-submission-v3')).legacy,true);
  items.delete('bespoke-draft-v3');
  items.set(legacyKeys[0],old);
  items.set(legacyKeys[2],old);
  items.set(legacyKeys[3],old);
  migrateEditor(storage);
  assert.equal(items.has(legacyKeys[2]),false);
  assert.equal(items.has(legacyKeys[3]),false);
  assert.equal(items.has('bespoke-draft-v3'),false);
  assert.equal(items.has('bespoke-team-session-v3'),false);
});

test('an interrupted upgrade leaves the old draft available for recovery', () => {
  const items = new Map([[legacyKeys[0],JSON.stringify({lessonId:'money-management',teamDraft:true})]]);
  assert.throws(()=>migrateEditor({getItem:k=>items.get(k),setItem:()=>{throw Error('full')}}),/full/);
  assert.ok(items.has(legacyKeys[0]));
  assert.ok(!items.has('bespoke-editor-migrated-v3'));
});

function browserStore(entries) {
  return {
    ...entries,
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; }
  };
}

test('receipt recovery is private to the lesson and owner and Leave clears all confirmations', () => {
  const browser = {localStorage: browserStore({unrelated:'keep'})};
  const receipt = {submissionId:'2026-12-30-0123456789abcdef', receivedAt:'2026-12-30T14:00:00Z'};
  const session = {lessonId:'money-management', ownerId:'a'.repeat(64), sessionToken:'b'.repeat(64),
    lastReceipt:{...receipt, notes:'Private', designKey:'Design', detailsKey:'Contacts'}};
  keepConfirmedReview(browser, session);
  const record = Object.values(browser.localStorage).find(value => typeof value === 'string' && value.includes(receipt.submissionId));
  assert.deepEqual(JSON.parse(record), receipt);
  assert.deepEqual(confirmedReview(browser, {...session, sessionToken:'c'.repeat(64)}), receipt);
  const otherLesson = {...session, lessonId:'goal-setting'}, otherOwner = {...session, ownerId:'d'.repeat(64)};
  assert.equal(confirmedReview(browser, otherLesson), null);
  assert.equal(confirmedReview(browser, otherOwner), null);
  keepConfirmedReview(browser, otherLesson);
  keepConfirmedReview(browser, otherOwner);
  assert.equal(clearBrowserEditors(browser, session).cleared, true);
  for (const team of [session, otherLesson, otherOwner]) assert.equal(confirmedReview(browser, team), null);
  assert.equal(browser.localStorage.unrelated, 'keep');
});

test('a refused or corrupt confirmation store cannot block sign-in or expose saved details', () => {
  const session = {lessonId:'money-management', ownerId:'a'.repeat(64),
    lastReceipt:{submissionId:'2026-12-30-0123456789abcdef', receivedAt:'2026-12-30T14:00:00Z'}};
  const blocked = {get localStorage() { throw Error('blocked'); }};
  keepConfirmedReview(blocked, session);
  assert.equal(confirmedReview(blocked, session), null);
  for (const raw of ['{', '{}', JSON.stringify({...session.lastReceipt, receivedAt:'invalid'})]) {
    assert.equal(confirmedReview({localStorage:{getItem:()=>raw}}, session), null);
  }
  const injected = JSON.stringify({...session.lastReceipt, detailsKey:'wrong', designKey:'wrong', notes:'Private'});
  assert.deepEqual(confirmedReview({localStorage:{getItem:()=>injected}}, session), session.lastReceipt);
});

test('a failed cleanup is reported without losing the review or skipping other old codes', () => {
  const blocked = 'bespoke-pending-submission-v1', other = blocked + ':goal-setting';
  const raw = JSON.stringify({editCode:'PREV-CODE', stage:'receipt', runId:81});
  const localStorage = browserStore({[blocked]:raw, [other]:raw});
  localStorage.setItem = (key, value) => {
    if (key === blocked) throw Error('write blocked');
    localStorage[key] = value;
  };
  const sessionStorage = browserStore({'bespoke-lead-code':'PREV-CODE'});
  assert.equal(retireWizardCodes({localStorage, sessionStorage}), false);
  assert.equal(localStorage[blocked], raw);
  assert.deepEqual(JSON.parse(localStorage[other]), {stage:'receipt', runId:81});
  assert.equal(sessionStorage.getItem('bespoke-lead-code'), null);
});

test('Leave tries both sessions once even if one removal and one service request fail', async () => {
  const wizard = {lessonId:'goal-setting', sessionToken:'a'.repeat(64)};
  const builder = {lessonId:'money-management', sessionToken:'b'.repeat(64)};
  const blocked = 'bespoke-previous-draft-v1';
  const localStorage = browserStore({
    [blocked]:'held', unrelated:'kept',
    'bespoke-team-session-v1':JSON.stringify({...wizard, editCode:'PREV-CODE'}),
    'bespoke-team-session-v3':JSON.stringify(builder),
    'bespoke-pending-submission-v1:old-lesson':'private'
  });
  for (const method of ['removeItem','setItem']) {
    const original = localStorage[method].bind(localStorage);
    localStorage[method] = (key, value) => {
      if (key === blocked) throw Error('blocked');
      original(key, value);
    };
  }
  const {cleared, sessions} = clearBrowserEditors({localStorage}, builder);
  assert.equal(cleared, false);
  assert.equal(localStorage.unrelated, 'kept');
  assert.equal(localStorage.getItem('bespoke-pending-submission-v1:old-lesson'), null);
  for (const v of [1,3]) assert.equal(localStorage.getItem('bespoke-team-session-v' + v), null);
  const calls = [];
  const revoked = await revokeEditorSessions(sessions, async (action, access) => {
    calls.push({action, ...access});
    if (access.lessonId === builder.lessonId) throw Error('offline');
    return {ok:true, left:true};
  });
  assert.equal(revoked, false);
  assert.deepEqual(calls, [{action:'leave', ...builder}, {action:'leave', ...wizard}]);
});
