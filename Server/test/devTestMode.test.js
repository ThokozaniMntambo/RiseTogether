const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const dev = require('../services/devTestMode');
const voice = require('../services/realtimeConfig');
const id = '507f1f77bcf86cd799439011';
test('authenticated backend indicator rejects missing, invalid and revoked sessions', async () => {
  const original = User.findById;
  Object.assign(process.env, { NODE_ENV: 'development', AI_DEV_TEST_MODE: 'true', AI_DEV_TEST_USER_IDS: id, JWT_SECRET: 'local-test-secret-with-at-least-32-characters' });
  User.findById = async () => ({ id, sessionVersion: 1 });
  const server = require('../app').listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/ai/dev-test-mode`;
  const get = token => fetch(url, { headers: token ? { Cookie: `rt_session=${token}` } : {} });
  try {
    assert.equal((await get()).status, 401);
    assert.equal((await get('invalid')).status, 401);
    assert.equal((await get(jwt.sign({ v: 0 }, process.env.JWT_SECRET, { subject: id }))).status, 401);
    const token = jwt.sign({ v: 1 }, process.env.JWT_SECRET, { subject: id });
    assert.deepEqual(await (await get(token)).json(), { active: true });
    process.env.AI_DEV_TEST_USER_IDS = '';
    assert.deepEqual(await (await get(token)).json(), { active: false });
    process.env.AI_DEV_TEST_USER_IDS = id; process.env.NODE_ENV = 'production';
    assert.deepEqual(await (await get(token)).json(), { active: false });
  } finally { User.findById = original; await new Promise(resolve => server.close(resolve)); }
});
test('voice durations and normal budget gates apply even inside the local text-testing exception', () => {
  Object.assign(process.env, { NODE_ENV: 'development', AI_DEV_TEST_MODE: 'true', AI_DEV_TEST_USER_IDS: id,
    REALTIME_ENABLED: 'true', REALTIME_ALLOWED_USER_IDS: id, REALTIME_PROJECT_HARD_CAP_CONFIRMED: 'true',
    OPENAI_REALTIME_API_KEY: 'mock-only', OPENAI_API_KEY: 'mock-feedback', REALTIME_MAX_SECONDS: '600', REALTIME_SESSION_RESERVE_USD: '2.75', AI_BUDGET_USD: '0.10' });
  const req = { user: { id }, socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' }, headers: { host: 'localhost:5000' } };
  dev.runAuthenticated(req, () => {
    assert.throws(() => voice.config(id), { code: 'VOICE_SHARED_BUDGET_TOO_SMALL' });
    process.env.AI_BUDGET_USD = '3.00';
    assert.equal(voice.config(id, 300).seconds, 300);
    assert.equal(voice.config(id, 600).seconds, 600);
    process.env.REALTIME_ALLOWED_USER_IDS = 'another-account';
    assert.throws(() => voice.config(id), { code: 'VOICE_ACCOUNT_NOT_ALLOWED' });
    process.env.REALTIME_ALLOWED_USER_IDS = id;
    process.env.REALTIME_PROJECT_HARD_CAP_CONFIRMED = 'false';
    assert.throws(() => voice.config(id), { code: 'VOICE_SPENDING_CAP_UNCONFIRMED' });
    process.env.REALTIME_PROJECT_HARD_CAP_CONFIRMED = 'true';
    process.env.NODE_ENV = 'production';
    process.env.AI_BUDGET_USD = '0.10';
    assert.throws(() => voice.config(id), { code: 'VOICE_SHARED_BUDGET_TOO_SMALL' });
  });
});
