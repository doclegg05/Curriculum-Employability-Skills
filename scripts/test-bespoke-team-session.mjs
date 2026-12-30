import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyKeys, migrateEditor, pendingForSession } from '../bespoke/team-session.mjs';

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
