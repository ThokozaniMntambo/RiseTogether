const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const AiUsage = require('../models/AiUsage');
const { reserve, reserveVoice, creditRejectedVoice, budgetSnapshot, authorizeDemoBudget } = require('../services/aiUsage');
const { VoiceReservation, VoiceReservationCredit } = require('../models/VoiceReservation');
const { AuthenticationError, APIConnectionError } = require('openai');
const originalUpdate = AiUsage.updateOne;
const originalFind = AiUsage.findOneAndUpdate;
const keys = ['NODE_ENV', 'AI_DEV_TEST_MODE', 'AI_DEV_TEST_USER_IDS', 'AI_USER_HOURLY_LIMIT', 'AI_USER_DAILY_LIMIT', 'AI_MAX_REQUESTS', 'AI_BUDGET_USD', 'AI_REQUEST_RESERVE_USD', 'OPENAI_MODEL', 'REALTIME_DEMO_BUDGET_USD'];
const env = Object.fromEntries(keys.map(key => [key, process.env[key]]));
const user = index => index.toString(16).padStart(24, '0');
let records;
function evaluate(record, expression) {
  if (typeof expression === 'string') return record[expression.slice(1)];
  if (typeof expression === 'number') return expression;
  if (expression.$ifNull) return evaluate(record, expression.$ifNull[0]) ?? expression.$ifNull[1];
  const [left, right] = expression.$subtract;
  return evaluate(record, left) - evaluate(record, right);
}
beforeEach(() => {
  for (const key of keys) delete process.env[key];
  records = new Map();
  // Isolate MongoDB; perform each conditional update synchronously to model atomic writes.
  AiUsage.updateOne = async ({ _id, $expr }, update) => {
    if ($expr?.$eq) {
      const doc = records.get(_id);
      if (!doc || evaluate(doc, $expr.$eq[0]) !== $expr.$eq[1]) return { matchedCount: 0 };
      Object.assign(doc, update.$set);
      (doc.demoAuthorizations ??= []).push(update.$push.demoAuthorizations);
      return { matchedCount: 1 };
    }
    if (!records.has(_id)) records.set(_id, { _id, ...update.$setOnInsert });
  };
  AiUsage.findOneAndUpdate = async (query, update) => {
    const doc = records.get(query._id);
    if (!doc || (query.count && !(doc.count < query.count.$lt))
      || (query.$expr && evaluate(doc, query.$expr.$lte[0]) > evaluate(doc, query.$expr.$lte[1]))) return null;
    for (const [key, increment] of Object.entries(update.$inc)) doc[key] = (doc[key] || 0) + increment;
    return { ...doc };
  };
});
after(() => {
  AiUsage.updateOne = originalUpdate; AiUsage.findOneAndUpdate = originalFind;
  for (const key of keys) { if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key]; }
});

test('persistent hourly limit is independent per authenticated user', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await reserve(user(1), 1000)).allowed, true);
  const blocked = await reserve(user(1), 1000);
  assert.equal(blocked.allowed, false); assert.match(blocked.message, /hourly/);
  assert.equal(blocked.retryAfter, 3599);
  assert.equal((await reserve(user(2), 1000)).allowed, true);
  assert.equal(records.get('career-coach:global-budget:v1').count, 4);
});
test('daily cap survives an hour rollover and new service invocation', async () => {
  process.env.AI_USER_DAILY_LIMIT = '2';
  assert.equal((await reserve(user(1), 1000)).allowed, true);
  assert.equal((await reserve(user(1), 3601000)).allowed, true);
  const freshService = require('../services/aiUsage');
  const blocked = await freshService.reserve(user(1), 7201000);
  assert.equal(blocked.allowed, false); assert.match(blocked.message, /daily/);
  assert.equal((await reserve(user(1), 86401000)).allowed, true);
});
test('atomic shared budget cannot be exceeded by concurrent accounts', async () => {
  process.env.AI_BUDGET_USD = '0.20';
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => reserve(user(i + 1), 1000)));
  assert.equal(results.filter(result => result.allowed).length, 2);
  const budget = records.get('career-coach:global-budget:v1');
  assert.equal(budget.reservedMicros, 200000); assert.equal(budget.count, 2);
  assert.equal(budget.expiresAt, undefined);
  // A later day does not replenish the lifetime budget.
  assert.equal((await reserve(user(99), 86401000)).allowed, false);
});
test('lifetime request cap independently blocks further attempts', async () => {
  process.env.AI_MAX_REQUESTS = '1';
  assert.equal((await reserve(user(1), 1000)).allowed, true);
  assert.equal((await reserve(user(2), 1000)).allowed, false);
  assert.equal(records.get('career-coach:global-budget:v1').count, 1);
});
test('invalid config and unreviewed model pricing fail closed before reserving usage', async () => {
  process.env.AI_BUDGET_USD = 'NaN';
  await assert.rejects(reserve(user(1)), /Invalid AI_BUDGET_USD/);
  delete process.env.AI_BUDGET_USD;
  process.env.OPENAI_MODEL = 'different-model';
  await assert.rejects(reserve(user(1)), /Configure AI_REQUEST_RESERVE_USD/);
  delete process.env.OPENAI_MODEL;
  process.env.AI_REQUEST_RESERVE_USD = '0.01';
  await assert.rejects(reserve(user(1)), /at least/);
  assert.equal(records.size, 0);
});
test('audio reservations atomically share the existing global budget with text requests', async () => {
  process.env.AI_BUDGET_USD = '10.10';
  assert.equal((await reserve(user(1), 1000, 'gpt-realtime-2.1-mini', 10000000)).allowed, true);
  assert.equal((await reserve(user(2), 1000, 'gpt-4.1-mini')).allowed, true);
  assert.equal((await reserve(user(3), 1000, 'gpt-realtime-2.1-mini', 10000000)).allowed, false);
  assert.equal(records.get('career-coach:global-budget:v1').reservedMicros, 10100000);
  await assert.rejects(reserve(user(4), 1000, 'gpt-realtime-2.1-mini', 0), /Invalid audio reservation/);
});

test('database failures propagate without granting permission to call AI', async () => {
  AiUsage.findOneAndUpdate = async () => { throw new Error('Database unavailable'); };
  await assert.rejects(reserve(user(1)), /Database unavailable/);
  assert.equal(records.has('career-coach:global-budget:v1'), false);
});

test('voice plus feedback reserve two slots and $2.85 atomically in the persistent shared pool', async () => {
  process.env.AI_BUDGET_USD = '3.00';
  const result = await Promise.all([reserve(user(1), 1000, 'gpt-realtime-2.1-mini', 2850000, 2), reserve(user(2), 1000, 'gpt-realtime-2.1-mini', 2850000, 2)]);
  assert.equal(result.filter(r => r.allowed).length, 1);
  const record = records.get('career-coach:global-budget:v1');
  assert.equal(record.reservedMicros, 2850000); assert.equal(record.count, 2);
  assert.equal((await require('../services/aiUsage').reserve(user(3), 86401000, 'gpt-realtime-2.1-mini', 2850000, 2)).allowed, false);
});

test('voice bundle is refused when two user request slots are not available', async () => {
  process.env.AI_USER_HOURLY_LIMIT = '1';
  assert.equal((await reserve(user(1), 1000, 'gpt-realtime-2.1-mini', 2850000, 2)).allowed, false);
  assert.equal(records.has('career-coach:global-budget:v1'), false);
});

function voiceLedger(t) {
  const reservations = new Map(), credits = new Map();
  const budgetId = 'career-coach:global-budget:v1';
  const currentSession = {};
  let pending = Promise.resolve();
  // Emulate serializable transactions and rollback without connecting to a real ledger.
  t.mock.method(AiUsage.db, 'transaction', callback => {
    const transaction = pending.then(async () => {
      const snapshots = [records, reservations, credits].map(rows => structuredClone(rows));
      try { return await callback(currentSession); }
      catch (error) {
        [records, reservations, credits].forEach((rows, i) => {
          rows.clear();
          for (const [key, value] of snapshots[i]) rows.set(key, value);
        });
        throw error;
      }
    });
    pending = transaction.catch(() => {});
    return transaction;
  });
  for (const [model, rows] of [[VoiceReservation, reservations], [VoiceReservationCredit, credits]]) {
    t.mock.method(model, 'create', async ([entry], { session }) => {
      assert.equal(session, currentSession);
      if (rows.has(entry._id)) throw Object.assign(new Error('duplicate attempt'), { code: 11000 });
      rows.set(entry._id, entry);
    });
    t.mock.method(model, 'findById', id => ({ session: session => {
      assert.equal(session, currentSession);
      return { lean: async () => rows.get(id) };
    } }));
  }
  const update = AiUsage.updateOne;
  t.mock.method(AiUsage, 'updateOne', async (query, change, options) => {
    if (!options.session) return update(query, change);
    assert.equal(options.session, currentSession);
    if (!change.$inc) return update(query, change);
    const record = records.get(query._id);
    if (!record || evaluate(record, query.$expr.$gte[0]) < query.$expr.$gte[1]) return { matchedCount: 0 };
    for (const [key, increment] of Object.entries(change.$inc)) record[key] = (record[key] || 0) + increment;
    return { matchedCount: 1 };
  });
  t.mock.method(AiUsage, 'findById', id => ({ lean: async () => records.get(id) }));
  return { reservations, credits, budget: () => records.get(budgetId) };
}

const voice = (id, userId = user(1)) => reserveVoice(id, userId, 'gpt-realtime-2.1-mini', 2750000, 100000);
const expiredKey = () => new AuthenticationError(401, { code: 'expired_secret_key' }, 'expired', new Headers({ 'x-request-id': 'req_test' }));

test('confirmed 401 credits both reservations exactly once while preserving all attempt counts', async t => {
  const ledger = voiceLedger(t);
  assert.equal((await voice('rejected')).allowed, true);
  const reservation = { ...ledger.reservations.get('rejected') };
  const counts = [...records].map(([id, entry]) => [id, entry.count]);
  const results = await Promise.all(Array.from({ length: 6 }, () => creditRejectedVoice('rejected', expiredKey())));
  assert.equal(results.filter(Boolean).length, 1);
  assert.deepEqual(ledger.reservations.get('rejected'), reservation);
  assert.deepEqual([...records].map(([id, entry]) => [id, entry.count]), counts);
  assert.equal(ledger.budget().reservedMicros, 2850000);
  assert.equal(ledger.credits.get('rejected').amountMicros, 2850000);
  assert.equal(ledger.credits.get('rejected').errorCode, 'expired_secret_key');
  assert.equal(ledger.credits.get('rejected').requestId, 'req_test');
  assert.equal((await budgetSnapshot(2850000)).remainingReservationUsd, 3);
  assert.equal(await creditRejectedVoice('historical-with-no-attempt-record', expiredKey()), false);
});

test('concurrent voice starts share the ceiling and ambiguous network failures retain the full bundle', async t => {
  const ledger = voiceLedger(t);
  const results = await Promise.all([voice('a'), voice('b', user(2))]);
  assert.equal(results.filter(result => result.allowed).length, 1);
  assert.equal(ledger.reservations.size, 1);
  const [attemptId] = ledger.reservations.keys();
  assert.equal(await creditRejectedVoice(attemptId, new APIConnectionError({ message: 'connection dropped' })), false);
  assert.equal(await creditRejectedVoice(attemptId, Object.assign(new Error('unverified status'), { status: 401 })), false);
  assert.equal(ledger.credits.size, 0);
  assert.equal((await budgetSnapshot(2850000)).remainingReservationUsd, 0.15);
});

test('an accepted voice reservation remains charged and credits restore capacity only for a different rejected attempt', async t => {
  process.env.AI_BUDGET_USD = '5.70';
  const ledger = voiceLedger(t);
  assert.equal((await voice('accepted')).allowed, true);
  assert.equal((await voice('rejected', user(2))).allowed, true);
  assert.equal(await creditRejectedVoice('rejected', expiredKey()), true);
  assert.equal((await voice('replacement', user(3))).allowed, true);
  assert.equal(ledger.reservations.size, 3);
  assert.deepEqual([...ledger.credits.keys()], ['rejected']);
  const snapshot = await budgetSnapshot(2850000);
  assert.equal(snapshot.reservedUsd, 8.55);
  assert.equal(snapshot.creditedUsd, 2.85);
  assert.equal(snapshot.remainingReservationUsd, 0);
  assert.equal(snapshot.reservedRequestSlots, 6);
});

test('failed credit balance update rolls back the credit record', async t => {
  const ledger = voiceLedger(t);
  assert.equal((await voice('rejected')).allowed, true);
  ledger.budget().reservedMicros = 0;
  await assert.rejects(creditRejectedVoice('rejected', expiredKey()), /could not be applied/);
  assert.equal(ledger.credits.size, 0);
  assert.equal(ledger.reservations.size, 1);
});

test('explicit demo allowance is isolated from historical dollars and still shares request limits', async t => {
  const ledger = voiceLedger(t);
  process.env.AI_BUDGET_USD = '42.25';
  process.env.AI_MAX_REQUESTS = '82';
  records.set('career-coach:global-budget:v1', { count: 78, reservedMicros: 42250000 });
  assert.equal((await voice('disabled')).allowed, false);
  process.env.REALTIME_DEMO_BUDGET_USD = '2.85';
  assert.equal((await budgetSnapshot(2850000, { voice: true })).fitsVoiceAndFeedback, true);
  assert.equal((await voice('first', user(2))).allowed, true);
  assert.equal((await voice('cannot-overspend', user(3))).allowed, false);
  assert.equal(await creditRejectedVoice('first', expiredKey()), true);
  assert.equal((await voice('second', user(4))).allowed, true);
  assert.equal(await creditRejectedVoice('second', expiredKey()), true);
  assert.equal((await voice('request-limit', user(5))).allowed, false);
  assert.equal(ledger.reservations.get('first').budgetPool, 'demo');
  assert.equal(ledger.credits.get('first').budgetPool, 'demo');
  assert.equal(ledger.budget().reservedMicros, 42250000);
  assert.equal(ledger.budget().creditedMicros, undefined);
  const demo = await budgetSnapshot(2850000, { voice: true });
  assert.equal(demo.remainingReservationUsd, 2.85);
  assert.equal(demo.remainingRequestSlots, 0);
  assert.equal(demo.fitsVoiceAndFeedback, false);
  delete process.env.REALTIME_DEMO_BUDGET_USD;
  assert.equal((await budgetSnapshot(2850000, { voice: true })).remainingReservationUsd, 0);
  process.env.REALTIME_DEMO_BUDGET_USD = '2.85';
  assert.equal((await budgetSnapshot(2850000, { voice: true })).reservedUsd, 5.70);
});

test('an explicit audited ceiling funds three more attempts without changing ledger history', async t => {
  const ledger = voiceLedger(t);
  process.env.REALTIME_DEMO_BUDGET_USD = '2.85';
  process.env.AI_MAX_REQUESTS = '200';
  const existing = { count: 80, reservedMicros: 42250000, demoReservedMicros: 2850000 };
  records.set('career-coach:global-budget:v1', { ...existing });
  const result = await authorizeDemoBudget({ expectedUsd: '2.85', totalUsd: '11.40', reason: 'Three additional demonstrations' });
  assert.equal(result.authorizedUsd, 11.4);
  for (const [key, value] of Object.entries(existing)) assert.equal(ledger.budget()[key], value);
  assert.deepEqual(ledger.budget().demoAuthorizations, [{
    previousMicros: 2850000, authorizedMicros: 11400000, reason: 'Three additional demonstrations', authorizedAt: result.authorizedAt,
  }]);
  const snapshot = await budgetSnapshot(2850000, { voice: true });
  assert.equal(snapshot.remainingReservationUsd, 8.55);
  assert.equal(snapshot.additionalVoiceSessions, 3);
  assert.equal(snapshot.ceilingSource, 'administrator_approval');
  const starts = await Promise.all(Array.from({ length: 4 }, (_, i) => voice(`demo-${i}`, user(i + 1))));
  assert.equal(starts.filter(start => start.allowed).length, 3);
  assert.equal((await budgetSnapshot(2850000, { voice: true })).additionalVoiceSessions, 0);
});

test('demo approval rejects invalid, stale and concurrent duplicate authorizations', async t => {
  const ledger = voiceLedger(t);
  const approval = { expectedUsd: '2.85', totalUsd: '8.55', reason: 'Lecturer demonstrations' };
  await assert.rejects(authorizeDemoBudget(approval), /Enable an administrator-approved/);
  process.env.REALTIME_DEMO_BUDGET_USD = '2.85';
  await assert.rejects(authorizeDemoBudget({ ...approval, totalUsd: 'Infinity' }), /Invalid new total/);
  await assert.rejects(authorizeDemoBudget({ ...approval, totalUsd: '2.85' }), /must exceed/);
  await assert.rejects(authorizeDemoBudget({ ...approval, reason: '' }), /approval reason/);
  const outcomes = await Promise.allSettled([authorizeDemoBudget(approval), authorizeDemoBudget(approval)]);
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  assert.match(outcomes.find(outcome => outcome.status === 'rejected').reason.message, /ceiling changed/);
  assert.equal(ledger.budget().demoAuthorizations.length, 1);
});

test('budget snapshot reads cumulative reservations without changing records or claiming provider funds', async () => {
  const original = AiUsage.findById;
  try {
    AiUsage.findById = id => { assert.equal(id, 'career-coach:global-budget:v1'); return { lean: async () => ({ count: 12, reservedMicros: 1200000 }) }; };
    const snapshot = await require('../services/aiUsage').budgetSnapshot(2850000);
    assert.equal(snapshot.remainingReservationUsd, 1.8);
    assert.equal(snapshot.fitsVoiceAndFeedback, false);
    assert.equal(snapshot.providerCreditBalanceVerified, false);
    assert.equal(records.size, 0);
    process.env.AI_BUDGET_USD = '4.05'; process.env.AI_MAX_REQUESTS = '200';
    const sufficient = await require('../services/aiUsage').budgetSnapshot(2850000);
    assert.equal(sufficient.remainingReservationUsd, 2.85); assert.equal(sufficient.fitsVoiceAndFeedback, true);
  } finally { AiUsage.findById = original; }
});


const devMode = require('../services/devTestMode');
function localRequest(id = user(1)) {
  return { user: { id }, socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' }, headers: { host: 'localhost:5000', origin: 'http://localhost:5173' } };
}
function enableDev() {
  process.env.NODE_ENV = 'development'; process.env.AI_DEV_TEST_MODE = 'true';
  process.env.AI_DEV_TEST_USER_IDS = user(1);
  process.env.AI_MAX_REQUESTS = '1'; process.env.AI_USER_HOURLY_LIMIT = '1';
  process.env.AI_USER_DAILY_LIMIT = '1'; process.env.AI_BUDGET_USD = '0.10';
}
test('local authenticated test account exceeds all caps while preserving and accumulating history', async () => {
  enableDev();
  await reserve(user(1), 1000);
  const historic = records.get('career-coach:global-budget:v1');
  await devMode.runAuthenticated(localRequest(), async () => {
    for (let i = 0; i < 3; i++) assert.equal((await reserve(user(1), 1000)).allowed, true);
    assert.equal((await reserve(user(1), 1000, 'gpt-realtime-2.1-mini', 2850000, 2)).allowed, false, 'voice never inherits the local quota exception');
  });
  assert.equal(records.get('career-coach:global-budget:v1'), historic);
  assert.equal(historic.count, 4); assert.equal(historic.reservedMicros, 400000);
  assert.equal((await reserve(user(1), 1000)).allowed, false);
});
test('voice feedback explicitly enforces normal limits within the local exception', async () => {
  enableDev();
  await reserve(user(1), 1000);
  await devMode.runAuthenticated(localRequest(), async () => {
    assert.equal((await reserve(user(1), 1000, 'gpt-4.1-mini', undefined, 1, { enforceLimits: true })).allowed, false);
  });
  assert.equal(records.get('career-coach:global-budget:v1').reservedMicros, 100000);
});
test('production, disabled flag, nonlocal and unapproved requests cannot relax caps', async () => {
  const cases = [
    () => { process.env.NODE_ENV = 'production'; },
    () => { process.env.NODE_ENV = 'test'; },
    () => { process.env.AI_DEV_TEST_MODE = 'false'; },
    req => { req.socket.remoteAddress = '192.168.1.5'; },
    req => { req.socket.localAddress = '192.168.1.1'; },
    req => { req.headers.host = 'example.com'; },
    req => { req.headers.origin = 'https://example.com'; },
    req => { req.headers['x-forwarded-for'] = '127.0.0.1'; },
    req => { req.user.id = user(2); },
    () => { process.env.AI_DEV_TEST_USER_IDS = ''; },
  ];
  for (const change of cases) {
    records.clear(); enableDev(); const req = localRequest(); change(req);
    await reserve(req.user.id, 1000);
    await devMode.runAuthenticated(req, async () => {
      assert.equal(devMode.active(req.user.id), false);
      assert.equal((await reserve(req.user.id, 1000)).allowed, false);
    });
  }
  assert.equal(devMode.eligible({ ...localRequest(), user: undefined }), false);
});
test('exception is scoped to authenticated user and database failures still fail closed', async () => {
  enableDev();
  await reserve(user(2), 1000);
  await devMode.runAuthenticated(localRequest(), async () => {
    assert.equal((await reserve(user(2), 1000)).allowed, false);
    AiUsage.findOneAndUpdate = async () => { throw new Error('Database unavailable'); };
    await assert.rejects(reserve(user(1), 1000), /Database unavailable/);
  });
});
