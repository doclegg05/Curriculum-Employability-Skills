import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { handleAction, hashEditCode, hashViewCode, submissionId } from '../netlify/functions/bespoke-handoff.mjs';
import { memoryStore } from './bespoke-test-store.mjs';
import selection from './test-fixtures/bespoke/selection-money-management.json' with {type:'json'};

const lessonId = selection.lesson.id, editCode = 'TEST-2468';
const start = { action: 'open', lessonId, editCode, startSession: true };
async function fixture() {
  const entries = new Map(), jobs = [];
  let draft;
  const github = {
    readDraft: async () => draft,
    async writeDraft(id, envelope) {
      draft = { sha: (draft ? 'b' : 'a').repeat(40), envelope };
      return draft.sha;
    },
    async findProposal() { return this.proposal; },
    async findRun() { return this.run; },
    async dispatchSpokeSignal(data, lesson, receipt) {
      jobs.push(receipt);
      return {id: 100 + jobs.length};
    }
  };
  const deps = { github, token: 'synthetic', draftKey: Buffer.alloc(32, 1), teamKeys: {[lessonId]:hashEditCode(editCode)},
    viewKeys: {[lessonId]:hashViewCode('VIEW-2468')} };
  // No process-local identity survives across these calls. Only the records do.
  const call = (body, changes) => handleAction({lessonId, ...body}, {...deps, store: memoryStore(entries), ...changes});
  const open = async () => (await call(start)).body.sessionToken;
  const a = await open(), b = await open();
  const save = (token, expectedRevision, selection) => call({ action:'save', sessionToken: token, mutationId: randomUUID(), expectedRevision, selection });
  const revision = (await save(a, null, selection)).body.revision;
  assert.ok(revision);
  const send = (sessionToken = a, data = selection, expectedRevision = revision, changes) =>
    call({ action:'send', sessionToken, expectedRevision, selection:data }, changes);
  const status = () => call({action:'status', submissionId:submissionId(selection), sessionToken:a});
  return {a,b,open,revision,call,save,send,status,jobs,entries,github};
}

test('F79 simultaneous independent sessions, delayed job listing, restart and changed save', async () => {
  const {a,b,send,status,jobs,github,revision,save,entries} = await fixture();
  const replies = await Promise.all(Array.from({length: 12}, (_,i) => send(i%2 ? a : b)));
  assert.deepEqual(jobs, [submissionId(selection)]);
  for (const {body} of replies) {
    assert.equal(body.submissionId, jobs[0]);
    assert.equal(body.status, 'processing');
  }
  assert.equal((await send()).body.runId,101);
  assert.equal((await status()).body.status,'processing');
  github.proposal = {url:'https://example.invalid/review'};
  assert.equal((await send(b)).body.status,'received');
  assert.equal(jobs.length,1);
  github.proposal = null;
  const changed = {...selection,unspoken:'Different design note'};
  const newer = await save(a,revision,changed);
  assert.equal((await send(a,changed,newer.body.revision)).body.status,'processing');
  assert.deepEqual(jobs,[submissionId(selection),submissionId(changed)]);
  for (const secret of [a,b,editCode,changed.unspoken]) assert.ok(!JSON.stringify([...entries]).includes(secret));
});

test('F79 an interrupted draft read leaves no reservation and permits a deliberate retry', async () => {
  const {send, github, status, jobs, a, b} = await fixture();
  const read = github.readDraft;
  github.readDraft = async () => { throw new Error('read unavailable'); };
  assert.equal((await send()).body.error, 'store');
  github.readDraft = read;
  const missing = (await status()).body;
  assert.equal(missing.status, 'failed');
  assert.equal(missing.reason, 'unreserved');
  assert.equal(missing.submissionId, submissionId(selection));
  assert.equal(jobs.length, 0);
  await Promise.all([send(a), send(b)]);
  assert.deepEqual(jobs, [missing.submissionId]);
  assert.equal((await status()).body.status, 'processing');
});

test('F79 a known run or a reservation made during the status lookup stays pending', async () => {
  const {call, a, github, send, jobs, status} = await fixture();
  const known = await call({action:'status', sessionToken:a, submissionId:submissionId(selection), runId:81});
  assert.equal(known.body.status, 'processing');
  const find = github.findRun;
  github.findRun = async () => {
    github.findRun = find;
    await send();
    return null;
  };
  assert.equal((await status()).body.status, 'processing');
  await send();
  assert.equal(jobs.length, 1);
});

test('F79 lost dispatch reply and interrupted claimant never release an uncertain attempt', async () => {
  const {send,jobs,github,status} = await fixture();
  github.dispatchSpokeSignal = async () => { jobs.push('lost'); throw new Error('lost acknowledgement'); };
  assert.equal((await send()).status,502);
  assert.equal((await send()).body.status,'processing');
  assert.deepEqual(jobs,['lost']);
  github.run = {id:101, status:'completed',conclusion:'failure'};
  assert.equal((await status()).body.status,'failed');
  const retried = await Promise.all([send(),send(),send()]);
  assert.equal(retried.filter(r=>r.status===502).length,1);
  assert.equal((await status()).body.status,'processing');
  assert.equal((await send()).body.status,'processing');
  assert.equal(jobs.length,2);
  github.proposal = {url:'https://example.invalid/receipt'};
  assert.equal((await status()).body.status,'received');
});

test('F79 a refused dispatch is visible to peers and one deliberate retry can replace it', async () => {
  for (const statusCode of [401, 403, 404, 422, 429]) {
    const {send, status, github, jobs, a, b} = await fixture();
    const dispatch = github.dispatchSpokeSignal;
    github.dispatchSpokeSignal = async () => { throw Object.assign(new Error('refused'), {status: statusCode}); };
    const refused = await send();
    assert.equal(refused.body.status, 'failed', String(statusCode));
    assert.equal(refused.body.submissionId, submissionId(selection));
    assert.equal((await status()).body.status, 'failed');
    github.dispatchSpokeSignal = dispatch;
    await Promise.all([send(a), send(b), send(a)]);
    assert.deepEqual(jobs, [submissionId(selection)]);
    assert.equal((await status()).body.runId, 101);
    github.run = {id:101, status:'completed', conclusion:'failure'};
    github.dispatchSpokeSignal = async () => { throw Object.assign(new Error('refused again'), {status: statusCode}); };
    assert.equal((await send()).body.status, 'failed');
    github.dispatchSpokeSignal = dispatch;
    await Promise.all([send(a), send(b)]);
    assert.equal((await status()).body.runId, 102);
    assert.equal(jobs.length, 2);
  }
});

test('F79 a late refusal cannot overwrite a newer attempt, even without a write ETag', async () => {
  for (const missingETag of [false, true]) {
    const {send, status, github, entries, a, revision} = await fixture();
    const store = memoryStore(entries);
    if (missingETag) {
      const write = store.setJSON;
      store.setJSON = async (...args) => ({modified: (await write(...args)).modified});
    }
    github.dispatchSpokeSignal = async (_, lesson, receipt) => {
      const key = 'reviews/' + lesson + '/' + receipt;
      const newer = {attempt: randomUUID(), after: 101, runId: 102};
      await store.setJSON(key, newer, {onlyIfMatch: entries.get(key).etag});
      throw Object.assign(new Error('late refusal'), {status:403});
    };
    assert.equal((await send(a, selection, revision, {store})).body.status, 'processing');
    assert.equal((await status()).body.runId, 102);
  }
});

test('F79 uncertain dispatch errors keep the reservation even after a retry', async () => {
  for (const error of [{status:408}, {status:503}, {status:403, ambiguous:true}]) {
    const {send, status, github} = await fixture();
    let attempts = 0;
    github.dispatchSpokeSignal = async () => {
      attempts++;
      throw Object.assign(new Error('unconfirmed'), error);
    };
    assert.equal((await send()).status, 502);
    assert.equal((await status()).body.status, 'processing');
    assert.equal((await send()).body.status, 'processing');
    assert.equal(attempts, 1);
  }
});

test('F79 a confirmed failed run admits one retry even when the failed listing lingers', async () => {
  const {send,status,github,jobs} = await fixture();
  await send();
  github.run = {id:101,status:'completed',conclusion:'failure'};
  await Promise.all([send(),send()]);
  assert.equal((await status()).body.runId,102);
  assert.equal((await send()).body.status,'processing');
  assert.equal(jobs.length,2);
});

test('F79 missing reservation storage refuses dispatch, and a crash after reservation stays pending', async () => {
  const {send,jobs,entries,a} = await fixture();
  const store = memoryStore(entries);
  store.setJSON = async () => {throw new Error('unavailable')};
  assert.equal((await send(a,selection,'a'.repeat(40),{store})).status,502);
  store.setJSON = async (...args) => {await memoryStore(entries).setJSON(...args); throw new Error('lost claim reply')};
  assert.equal((await send(a,selection,'a'.repeat(40),{store})).status,502);
  assert.equal((await send()).body.status,'processing');
  assert.equal(jobs.length,0);
});

test('F258 Leave rejects all restored, expired, cross-lesson and old-client edits without losing a shared save', async () => {
  const {call,open,a,b,revision,jobs,entries} = await fixture();
  assert.equal((await call({action:'open',editCode})).body.error,'session');
  const view = await call({...start,editCode:'VIEW-2468'});
  assert.equal(view.body.access,'view'); assert.ok(!view.body.sessionToken);
  assert.equal((await call({action:'leave',sessionToken:a})).body.left,true);
  for (const action of ['open','save','history','openRevision','send','status']) {
    for (const access of [{sessionToken:a},{editCode},{sessionToken:a,editCode}]) {
      const denied = await call({action,...access,selection,expectedRevision:revision,mutationId:randomUUID()});
      assert.equal(denied.status,403,action);assert.ok(!denied.body.selection);
    }
  }
  assert.equal((await call({action:'open',sessionToken:b,lessonId:'goal-setting'})).status,403);
  assert.equal((await call({action:'open',sessionToken:b},{teamKeys:{[lessonId]:hashEditCode('NEXT-2468')}})).status,403);
  assert.equal((await call({action:'open',sessionToken:b})).body.revision,revision);
  for(const item of entries.values()) item.data.expiresAt = Date.now()-1;
  assert.equal((await call({action:'open',sessionToken:b})).status,403);
  assert.deepEqual((await call({action:'open',sessionToken:await open()})).body.selection,selection);
  assert.equal(jobs.length,0);
});

test('F258 requests paused on a draft read cannot start a write after Leave', async () => {
  const {call,github,a,save,send,revision,jobs} = await fixture();
  let release;
  const paused = new Promise(r=>{release=r});
  const original = github.readDraft;
  let count = 0, signal;
  const started = new Promise(r=>{signal=r});
  github.readDraft = async () => { if (++count===2) signal(); await paused; return original(); };
  const pending = [save(a,revision,{...selection,unspoken:'Too late'}),send()];
  await started;
  await call({action:'leave',sessionToken:a});
  release();
  for (const result of await Promise.all(pending)) assert.equal(result.status,403);
  assert.equal(jobs.length,0);
  assert.equal((await original()).sha,revision);
});

test('F79 missing packages and unknown conclusions cannot release a pending receipt', async () => {
  const {send,status,github,jobs} = await fixture();
  await send();
  for (const conclusion of ['success',null,undefined,'unknown']) {
    github.run = {id:101,status:'completed',conclusion,updatedAt:'2020-01-01T00:00:00Z'};
    assert.equal((await status()).body.status,'processing');
    assert.equal((await send()).body.status,'processing');
    assert.equal(jobs.length,1);
  }
});
