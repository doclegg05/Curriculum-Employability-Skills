import assert from 'node:assert/strict';
import test from 'node:test';

const { pollStep, POLL_MS, POLL_MAX_MS, SLOW_AFTER_MS, CHECKING_NOTICE, SLOW_NOTICE, expectedReceipt, matchingReceipt } = await import('../bespoke/send-poll.mjs');
const {submissionId, digest} = await import('../netlify/functions/_shared/selection.mjs');

const processing = { ok: true, status: 'processing' };
const offline = { ok: false, error: 'network', message: 'Could not reach the shared store.' };

test('the browser expects the service receipt for exactly the saved selection', async () => {
  const original = {
    submittedAt: '2026-10-07T23:59:59.999Z', date: '2026-10-07',
    design: {samples: {title: 'Café “budget” 😀', boxes: ['First', 'Second']}},
    team: {name: 'Sample', spokesperson: {name: 'Instructor'}}, unspoken: 'One\nTwo',
    alternatives: {active: 'B', otherDesign: {roles: {sidebar: 'mauve'}}}
  };
  const identity = value => ({submissionId: submissionId(value), selectionSha256: digest(value)});
  const expected = identity(original);
  assert.deepEqual(await expectedReceipt(original), expected);
  assert.deepEqual(await expectedReceipt(Object.fromEntries(Object.entries(original).reverse())), expected);
  for (const change of [{unspoken: 'One'}, {alternatives: {active: 'A'}}, {submittedAt: '2026-10-08T00:00:00Z'},
    {legacySelection: {'2': 'second', '10': 'tenth'}}]) {
    const edited = {...original, ...change};
    assert.notEqual((await expectedReceipt(edited)).submissionId, expected.submissionId);
    assert.deepEqual(await expectedReceipt(edited), identity(edited));
  }
});

test('only a response for the requested submission can advance its status', () => {
  const id = '2026-10-07-0123456789abcdef';
  const expected = {submissionId: id, selectionSha256: '0123456789abcdef'.repeat(4)};
  for (const status of ['received', 'processing', 'failed']) {
    const ok = {ok: true, status, submissionId: id};
    assert.equal(matchingReceipt(ok, expected), true);
    assert.equal(matchingReceipt({...ok, ...expected}, expected), true);
    assert.equal(matchingReceipt({...ok, selectionSha256: 'f'.repeat(64)}, expected), false);
    assert.equal(matchingReceipt({...ok, submissionId: id.replace('0', '1')}, expected), false);
    assert.equal(matchingReceipt({...ok, submissionId: undefined}, undefined), false);
    assert.equal(matchingReceipt({...ok, ok: false}, expected), false);
  }
  assert.equal(matchingReceipt({ok: true, status: 'unknown', submissionId: id}, expected), false);
});

test('a receipt ends the wait', () => {
  assert.deepEqual(pollStep({ result: { ok: true, status: 'received' } }), { kind: 'received' });
});

test('a run that failed ends the wait', () => {
  assert.deepEqual(pollStep({ result: { ok: true, status: 'failed' } }), { kind: 'failed' });
});

test('a request still processing is checked again at the usual pace', () => {
  assert.deepEqual(pollStep({ result: processing, failures: 2 }), { kind: 'wait', retryIn: POLL_MS, failures: 0, notice: null });
});

test('one failed check keeps checking instead of ending the wait', () => {
  const step = pollStep({ result: offline });
  assert.equal(step.kind, 'wait');
  assert.equal(step.failures, 1);
  assert.equal(step.retryIn, POLL_MS * 2);
  assert.equal(step.notice, CHECKING_NOTICE);
});

test('repeated failures slow down, up to a ceiling', () => {
  assert.equal(pollStep({ result: offline, failures: 1 }).retryIn, POLL_MS * 4);
  assert.equal(pollStep({ result: offline, failures: 9 }).retryIn, POLL_MAX_MS);
});

test('a timeout, a busy service and an unreadable answer are all worth another check', () => {
  for (const result of [{ ok: false, error: 'timeout' }, { ok: false, error: 'store', httpStatus: 502 }, { ok: false, error: 'setup', httpStatus: 503 }, { ok: false, httpStatus: 429 }]) {
    assert.equal(pollStep({ result }).kind, 'wait', JSON.stringify(result));
  }
});

test('a refused code or request stops the wait, because asking again changes nothing', () => {
  assert.deepEqual(pollStep({ result: { ok: false, error: 'code', httpStatus: 403 } }), { kind: 'stopped' });
  assert.deepEqual(pollStep({ result: { ok: false, error: 'selection', httpStatus: 400 } }), { kind: 'stopped' });
});

test('after five minutes the team is told it is slow and to tell Britt', () => {
  assert.equal(pollStep({ result: processing, elapsedMs: SLOW_AFTER_MS }).notice, SLOW_NOTICE);
  assert.equal(pollStep({ result: offline, elapsedMs: SLOW_AFTER_MS + 1 }).notice, SLOW_NOTICE);
  assert.match(SLOW_NOTICE, /tell Britt/);
});
