const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const jwt = require('jsonwebtoken');
const { AuthenticationError } = require('openai');
const live = require('../services/realtimeInterview');
const Lease = require('../models/RealtimeLease');
const usage = require('../services/aiUsage');
const coach = require('../services/interviewCoach');
const User = require('../models/User');
const user = '507f1f77bcf86cd799439011';
const setup = { jobTitle: 'Developer', company: 'Example', interviewType: 'Technical' };
const envKeys = ['OPENAI_API_KEY', 'REALTIME_ENABLED', 'REALTIME_ALLOWED_USER_IDS', 'REALTIME_PROJECT_HARD_CAP_CONFIRMED', 'OPENAI_REALTIME_API_KEY', 'REALTIME_SESSION_RESERVE_USD', 'REALTIME_MAX_SECONDS', 'AI_BUDGET_USD', 'JWT_SECRET'];
const env = Object.fromEntries(envKeys.map(k => [k, process.env[k]]));
const originals = { create: Lease.create, find: Lease.find, update: Lease.updateOne, delete: Lease.deleteOne, reserve: usage.reserve, reserveVoice: usage.reserveVoice, creditRejectedVoice: usage.creditRejectedVoice, evaluate: coach.evaluateConversation, user: User.findById };
let server, base, lease, reserveCalls = 0, hangups = 0;
function enable() { Object.assign(process.env, { OPENAI_API_KEY: 'mock-feedback', REALTIME_ENABLED: 'true', REALTIME_ALLOWED_USER_IDS: user, REALTIME_PROJECT_HARD_CAP_CONFIRMED: 'true', OPENAI_REALTIME_API_KEY: 'mock-key', REALTIME_SESSION_RESERVE_USD: '10', REALTIME_MAX_SECONDS: '300', AI_BUDGET_USD: '20.00' }); }
function dependencies() {
  const socket = new EventEmitter(); socket.socket = new EventEmitter(); socket.close = () => socket.socket.emit('close');
  return { socket, provider: { realtime: { calls: { create: async input => {
    assert.equal(input.session.audio.input.turn_detection.interrupt_response, true);
    return new Response('v=0 answer', { headers: { location: '/v1/realtime/calls/rtc_mock' } });
  }, hangup: async () => { hangups++; } } } }, connect: () => { setImmediate(() => socket.socket.emit('open')); return socket; } };
}
before(async () => {
  process.env.JWT_SECRET = 'realtime-test-only-secret-with-at-least-32-characters';
  User.findById = async id => ({ id });
  Lease.create = async value => { if (lease) throw Object.assign(new Error('duplicate'), { code: 11000 }); lease = value; };
  Lease.updateOne = async () => ({}); Lease.deleteOne = async () => { lease = null; };
  usage.reserve = async (_id, _now, _model, amount, _count, options) => { reserveCalls++; if (amount !== undefined) assert.equal(amount, 10100000); assert.equal(options.enforceLimits, true); return { allowed: true }; };
  usage.reserveVoice = async (_attempt, id, model, voice, feedback) => usage.reserve(id, undefined, model, voice + feedback, 2, { enforceLimits: true });
  server = require('../app').listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api/ai/interview-coach/realtime`;
});
after(async () => {
  Object.assign(Lease, { create: originals.create, find: originals.find, updateOne: originals.update, deleteOne: originals.delete }); usage.reserve = originals.reserve; coach.evaluateConversation = originals.evaluate; User.findById = originals.user;
  usage.reserveVoice = originals.reserveVoice;
  usage.creditRejectedVoice = originals.creditRejectedVoice;
  for (const k of envKeys) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  await new Promise(r => server.close(r));
});

test('initial authentication failure supplies the same durable attempt ID to reconciliation', async () => {
  enable();
  const reserveVoice = usage.reserveVoice;
  const creditRejectedVoice = usage.creditRejectedVoice;
  const error = new AuthenticationError(401, { code: 'expired_secret_key' }, 'expired', new Headers());
  let attemptId;
  let reconciled = false;
  try {
    usage.reserveVoice = async (id, ...args) => {
      attemptId = id;
      assert.equal(lease.sessionId, id);
      return reserveVoice(id, ...args);
    };
    usage.creditRejectedVoice = async (id, rejection) => {
      assert.equal(id, attemptId);
      assert.equal(rejection, error);
      reconciled = true;
    };
    const deps = dependencies();
    deps.provider.realtime.calls.create = async () => { throw error; };
    await assert.rejects(live.create(user, setup, 'v=0 offer', 'marin', deps), error);
    assert.equal(reconciled, true);
    assert.equal(lease, null);
  } finally {
    usage.reserveVoice = reserveVoice;
    usage.creditRejectedVoice = creditRejectedVoice;
    reserveCalls--;
  }
});

test('session-start failure logs only sanitized metadata for the durable attempt', async t => {
  enable();
  const info = t.mock.method(console, 'info', () => {});
  const failures = t.mock.method(console, 'error', () => {});
  t.mock.method(usage, 'creditRejectedVoice', async () => false);
  const deps = dependencies();
  deps.provider.realtime.calls.create = async () => {
    throw new AuthenticationError(401, { code: 'expired_secret_key', type: 'private-payload' }, 'sk-secret private interview', new Headers({ 'x-request-id': 'req_mock_create', authorization: 'Bearer private-token' }));
  };
  const attemptId = '0e62e81b-2c33-48dd-a8c3-7af06904d2c8';
  try {
    await assert.rejects(live.create(user, setup, 'v=0 private-offer', 'marin', { ...deps, attemptId }), { status: 401 });
  } finally {
    reserveCalls--;
  }
  const entries = [...info.mock.calls, ...failures.mock.calls].map(call => JSON.parse(call.arguments[1]));
  assert.deepEqual(entries.map(entry => entry.event), ['reservation_committed', 'provider_create_started', 'failure']);
  assert.ok(entries.every(entry => entry.attemptId === attemptId));
  assert.deepEqual(entries.at(-1), {
    timestamp: entries.at(-1).timestamp, operation: 'create', event: 'failure', attemptId, stage: 'provider_create',
    status: 502, upstreamStatus: 401, code: 'VOICE_PROVIDER_AUTHENTICATION', errorType: 'AuthenticationError', providerRequestId: 'req_mock_create',
  });
  assert.doesNotMatch(JSON.stringify(entries), /private|sk-secret|Bearer/);
});
test('rollout fails closed without explicit enablement, allowlist, project hard cap and reserve', () => {
  for (const key of ['OPENAI_API_KEY', 'REALTIME_ENABLED', 'REALTIME_ALLOWED_USER_IDS', 'REALTIME_PROJECT_HARD_CAP_CONFIRMED', 'OPENAI_REALTIME_API_KEY', 'REALTIME_SESSION_RESERVE_USD']) {
    enable(); delete process.env[key]; assert.throws(() => live.config(user));
  }
  enable(); assert.throws(() => live.config('other')); process.env.REALTIME_MAX_SECONDS = '901'; assert.throws(() => live.config(user)); enable();
});
test('authenticated routes reject missing JWT, foreign origins, invalid offers and session ownership', async t => {
  const info = t.mock.method(console, 'info', () => {});
  const failures = t.mock.method(console, 'error', () => {});
  const post = (suffix, body, cookie = true, extra = {}) => fetch(base + suffix, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: `rt_session=${jwt.sign({}, process.env.JWT_SECRET, { subject: user })}` } : {}), ...extra }, body: JSON.stringify(body) });
  assert.equal((await post('/sessions', {}, false)).status, 401);
  assert.equal((await post('/sessions', {}, true, { Origin: 'https://evil.example' })).status, 403);
  const invalid = await post('/sessions', { setup, sdp: 'invalid' });
  assert.equal(invalid.status, 422);
  const attemptId = invalid.headers.get('x-voice-attempt-id');
  assert.match(attemptId, /^[0-9a-f-]{36}$/);
  assert.equal((await invalid.json()).attemptId, attemptId);
  const events = info.mock.calls.map(call => JSON.parse(call.arguments[1]));
  assert.deepEqual(events.map(entry => entry.event), ['request_received', 'response_sent']);
  assert.ok(events.every(entry => entry.attemptId === attemptId));
  assert.equal(events[1].status, 422);
  assert.equal(JSON.parse(failures.mock.calls[0].arguments[1]).stage, 'validation');
  assert.equal((await post('/sessions/not-owned/feedback', {})).status, 404);
  assert.equal(reserveCalls, 0);
});
test('server owns configuration, transcript, concurrency, shared budget and idempotent feedback', async t => {
  const info = t.mock.method(console, 'info', () => {});
  enable(); const deps = dependencies(); const result = await live.create(user, setup, 'v=0 offer', 'marin', deps);
  const events = info.mock.calls.map(call => JSON.parse(call.arguments[1]));
  assert.deepEqual(events.map(entry => entry.event), ['reservation_committed', 'provider_create_started', 'provider_create_succeeded', 'sideband_connect_started', 'sideband_connect_succeeded']);
  assert.ok(events.every(entry => entry.attemptId === result.id));
  const s = live.owned(result.id, user); assert.throws(() => live.owned(result.id, 'other')); assert.equal(result.sdp, 'v=0 answer');
  await assert.rejects(live.create(user, setup, 'v=0 offer', 'marin', dependencies()), { status: 409 });
  deps.socket.emit('event', { type: 'response.output_audio_transcript.done', item_id: 'q', transcript: 'Describe your project.' });
  deps.socket.emit('event', { type: 'conversation.item.input_audio_transcription.completed', item_id: 'a', transcript: 'I built a React app for students. I interviewed three users and added a search tool. Then I tested the results against their needs.' });
  deps.socket.emit('event', { type: 'conversation.item.input_audio_transcription.completed', item_id: 'a', transcript: 'duplicate' });
  assert.equal(s.transcript.length, 2);
  coach.evaluateConversation = async input => { assert.equal(input.transcript[1].text, s.transcript[1].text); return { evaluation: { overallScore: 70 } }; };
  await live.stop(s); await live.stop(s); assert.equal(hangups, 1); assert.equal(lease, null);
  const report = await live.report(s); assert.equal(report.evaluation.overallScore, 70); await live.report(s); assert.equal(reserveCalls, 1);
});
test('session reconfiguration ends provider call and insufficient transcript is never scored', async () => {
  const deps = dependencies(); const result = await live.create(user, setup, 'v=0 offer', 'cedar', deps); const s = live.owned(result.id, user);
  deps.socket.emit('event', { type: 'session.updated' }); await live.stop(s);
  assert.equal(s.ended, true); assert.equal((await live.report(s)).evaluation, null); assert.equal(hangups, 2);
});
test('backend duration and abandoned-heartbeat timers terminate provider calls independently of client timers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const deps = dependencies(); const first = await live.create(user, setup, 'v=0 offer', 'marin', deps); const s = live.owned(first.id, user);
  s.lastSeen += 600000; // Keep heartbeat alive to isolate the duration limit.
  t.mock.timers.tick(300001); await live.stop(s);
  assert.equal(s.reason, 'Session time limit reached'); assert.equal(lease, null);
  const second = await live.create(user, setup, 'v=0 offer', 'marin', dependencies()); const abandoned = live.owned(second.id, user);
  t.mock.timers.tick(35001); await live.stop(abandoned);
  assert.equal(abandoned.reason, 'Connection lost'); assert.equal(lease, null);
});

test('uncertain provider termination retains lease until orphan reaper confirms hangup', async () => {
  const deps = dependencies(); deps.provider.realtime.calls.hangup = async () => { throw new Error('Provider unavailable'); };
  const result = await live.create(user, setup, 'v=0 offer', 'marin', deps); const s = live.owned(result.id, user);
  await live.stop(s); assert.ok(lease); assert.equal(s.cleanupPending, true); assert.match(s.reason, /cleanup pending/);
  Lease.find = () => ({ limit: async () => [{ _id: user, sessionId: result.id, callId: 'rtc_mock' }] });
  await live.reap(deps); assert.ok(lease, 'reaper also fails closed');
  const recovered = dependencies(); await live.reap(recovered); assert.equal(lease, null);
});

test('server transcript preserves conversation order when input transcription arrives late', () => {
  const s = { transcript: [] };
  live.capture(s, { type: 'conversation.item.created', item: { id: 'user-answer' } });
  live.capture(s, { type: 'conversation.item.created', item: { id: 'follow-up' }, previous_item_id: 'user-answer' });
  live.capture(s, { type: 'response.output_audio_transcript.done', item_id: 'follow-up', transcript: 'How did you test it?' });
  live.capture(s, { type: 'conversation.item.input_audio_transcription.completed', item_id: 'user-answer', transcript: 'I built a project.' });
  assert.deepEqual(s.transcript.map(t => t.id), ['user-answer', 'follow-up']);
});

test('sideband handshake rejection retains upstream HTTP status and request ID for diagnostics', async () => {
  const deps = dependencies(); let resumed = false;
  deps.socket.socket.terminate = () => deps.socket.socket.emit('close');
  deps.connect = () => {
    setImmediate(() => deps.socket.socket.emit('unexpected-response', null, { statusCode: 403, headers: { 'x-request-id': 'req_handshake_test' }, resume: () => { resumed = true; } }));
    return deps.socket;
  };
  await assert.rejects(live.create(user, setup, 'v=0 offer', 'marin', deps), { status: 403, request_id: 'req_handshake_test' });
  assert.equal(resumed, true); assert.equal(lease, null);
});

test('a sideband failure is returned while hangup is pending and the durable lease stays held', async t => {
  const deps = dependencies();
  let releaseHangup;
  deps.provider.realtime.calls.hangup = () => new Promise(resolve => { releaseHangup = resolve; });
  deps.connect = () => {
    setImmediate(() => deps.socket.socket.emit('close'));
    return deps.socket;
  };
  const attemptId = 'pending-cleanup-test';
  try {
    const result = await Promise.race([
      live.create(user, setup, 'v=0 offer', 'marin', { ...deps, attemptId }).catch(error => error),
      new Promise(resolve => { const timer = setTimeout(() => resolve(null), 500); timer.unref(); }),
    ]);
    assert.equal(result?.code, 'VOICE_SIDEBAND_CLOSED');
    assert.equal(lease.sessionId, attemptId);
  } finally {
    releaseHangup?.();
    await live.stop(live.owned(attemptId, user));
  }
  assert.equal(lease, null);
});

test('the opt-in demonstration is capped at five minutes and includes only one feedback attempt', async t => {
  const original = process.env.REALTIME_DEMO_BUDGET_USD;
  process.env.REALTIME_DEMO_BUDGET_USD = '10.10';
  try {
    assert.equal(live.config(user).seconds, 300);
    assert.throws(() => live.config(user, 600), { code: 'VOICE_DURATION_NOT_ALLOWED' });
    const deps = dependencies();
    const result = await live.create(user, setup, 'v=0 offer', 'marin', deps);
    const session = live.owned(result.id, user);
    await live.stop(session);
    session.feedbackReserved = false;
    session.transcript.push({ role: 'candidate', text: 'A substantial answer with enough interview detail to request an evaluation. '.repeat(2) });
    await assert.rejects(live.report(session), { code: 'VOICE_DEMO_FEEDBACK_USED' });
  } finally {
    if (original === undefined) delete process.env.REALTIME_DEMO_BUDGET_USD;
    else process.env.REALTIME_DEMO_BUDGET_USD = original;
  }
});

test('one-minute warning and ten-minute deadline are server-owned and do not interrupt the candidate', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  process.env.REALTIME_MAX_SECONDS = '600';
  const result = await live.create(user, setup, 'v=0 offer', 'marin', dependencies()); const s = live.owned(result.id, user);
  s.lastSeen += 700000;
  t.mock.timers.tick(539999); assert.equal(Boolean(s.oneMinuteWarning), false);
  t.mock.timers.tick(1); assert.equal(s.oneMinuteWarning, true); assert.equal(s.ended, false);
  t.mock.timers.tick(60001); await live.stop(s); assert.equal(s.reason, 'Session time limit reached');
  process.env.REALTIME_MAX_SECONDS = '300';
});

test('server usage cutoff and response ceiling end paid conversation with available transcript retained', async () => {
  const deps = dependencies(); const result = await live.create(user, setup, 'v=0 offer', 'marin', deps); const s = live.owned(result.id, user);
  deps.socket.emit('event', { type: 'conversation.item.input_audio_transcription.completed', item_id: 'answer', transcript: 'I tested a solution with real users.' });
  const event = { type: 'response.done', response: { id: 'usage1', usage: { input_tokens: 100000, output_tokens: 40000 } } };
  deps.socket.emit('event', event); await live.stop(s);
  assert.equal(s.reason, 'Session cost safety limit reached'); assert.equal(s.transcript.length, 1);
  const other = dependencies(); const next = await live.create(user, setup, 'v=0 offer', 'marin', other); const s2 = live.owned(next.id, user);
  for (let i = 0; i < 25; i++) other.socket.emit('event', { type: 'response.created' });
  await live.stop(s2); assert.equal(s2.reason, 'Conversation usage limit reached');
});

test('missing/cancelled usage consumes an allowance and repeated response.done events are not double counted', async () => {
  const deps = dependencies(); const result = await live.create(user, setup, 'v=0 offer', 'marin', deps); const s = live.owned(result.id, user);
  const event = { type: 'response.done', response: { id: 'cancelled', status: 'cancelled' } };
  deps.socket.emit('event', event); deps.socket.emit('event', event);
  assert.equal(s.usageUpperMicros, 174000); assert.equal(s.ended, false);
  await live.stop(s);
});

test('prepaid feedback attempts are single use; a provider retry requires another quota reservation', async () => {
  const deps = dependencies(); const result = await live.create(user, setup, 'v=0 offer', 'marin', deps); const s = live.owned(result.id, user);
  s.transcript.push({ id: 'answer', role: 'candidate', text: 'I created a student job board, interviewed three users, tested search results and improved the filters based on their feedback.' });
  const evaluate = coach.evaluateConversation; let attempts = 0;
  coach.evaluateConversation = async () => { if (++attempts === 1) throw new Error('Mock provider failure'); return { evaluation: { overallScore: 75 } }; };
  try {
    await live.stop(s); const before = reserveCalls;
    await assert.rejects(live.report(s)); assert.equal(reserveCalls, before); assert.equal(s.feedbackReserved, false);
    const report = await live.report(s); assert.equal(report.evaluation.overallScore, 75); assert.equal(reserveCalls, before + 1);
    await live.report(s); assert.equal(attempts, 2);
  } finally { coach.evaluateConversation = evaluate; }
});

test('quota denial creates no provider call and releases unused lease', async () => {
  const before = hangups;
  usage.reserve = async () => ({ allowed: false, message: 'Budget exhausted' });
  await assert.rejects(live.create(user, setup, 'v=0 offer', 'marin', dependencies()), { status: 429 });
  assert.equal(lease, null); assert.equal(hangups, before);
});
test('approved 5- and 10-minute sessions remain active beyond 60 seconds and expire at their server deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  enable(); process.env.REALTIME_MAX_SECONDS = '600';
  usage.reserve = async (...args) => { assert.equal(args[5].enforceLimits, true); return { allowed: true }; };
  for (const seconds of [300, 600]) {
    const deps = dependencies(); deps.durationSeconds = seconds;
    const result = await live.create(user, setup, 'v=0 offer', 'marin', deps), s = live.owned(result.id, user);
    assert.equal(result.expiresAt - result.startedAt, seconds * 1000); assert.equal(result.durationSeconds, seconds);
    for (let i = 0; i < 3; i++) { t.mock.timers.tick(20000); await live.heartbeat(s); }
    t.mock.timers.tick(1001); assert.equal(s.ended, false, 'no prototype one-minute clamp');
    s.lastSeen += 700000;
    t.mock.timers.tick(seconds * 1000 - 61000); await live.stop(s);
    assert.equal(s.reason, 'Session time limit reached'); assert.equal(lease, null);
  }
  assert.match(live.sessionConfig(setup, 'marin', 300).instructions, /up to 5 minutes/);
});
test('duration validation never silently increases the approved server maximum', () => {
  enable(); process.env.REALTIME_MAX_SECONDS = '300';
  assert.equal(live.config(user, 300).seconds, 300);
  for (const value of [60, 301, '300', 600, 3600]) assert.throws(() => live.config(user, value), { code: 'VOICE_DURATION_NOT_ALLOWED' });
  process.env.REALTIME_MAX_SECONDS = '60'; assert.throws(() => live.config(user, 300), { code: 'VOICE_LIMITS_INVALID' }); enable();
});
test('configuration endpoint checks shared capacity read-only and never claims live verification', async () => {
  enable(); const original = usage.budgetSnapshot, before = reserveCalls;
  const headers = { Cookie: `rt_session=${jwt.sign({}, process.env.JWT_SECRET, { subject: user })}` };
  try {
    usage.budgetSnapshot = async () => ({ fitsVoiceAndFeedback: true });
    let response = await fetch(base + '/configuration', { headers }); const data = await response.json();
    assert.equal(data.configurationReady, true); assert.deepEqual(data.allowedDurations, [300]); assert.match(data.verification, /not verified/); assert.equal(data.budgetEnforced, true);
    usage.budgetSnapshot = async () => ({ fitsVoiceAndFeedback: false }); response = await fetch(base + '/configuration', { headers }); assert.equal((await response.json()).configurationReady, false);
    usage.budgetSnapshot = async () => { throw new Error('private database details'); }; response = await fetch(base + '/configuration', { headers });
    const failure = await response.json(); assert.equal(failure.blockers.at(-1).code, 'VOICE_BUDGET_UNAVAILABLE'); assert.ok(!JSON.stringify(failure).includes('private database details')); assert.equal(reserveCalls, before);
  } finally { usage.budgetSnapshot = original; }
});
