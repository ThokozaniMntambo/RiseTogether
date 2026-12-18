const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validate, configureDns } = require('../services/environment');
const valid = { MONGODB_DB_NAME: 'risetogether_prod', MONGODB_URI: 'mongodb://localhost/risetogether', JWT_SECRET: 'a-unique-generated-secret-at-least-32-characters', CLIENT_ORIGIN: 'http://localhost:5173' };
test('startup validates configuration without exposing secrets or enabling services', () => {
  assert.doesNotThrow(() => validate(valid));
  for (const change of [{ JWT_SECRET: 'replace-with-a-random-secret-of-at-least-32-characters' }, { MONGODB_URI: 'invalid' }, { CLIENT_ORIGIN: 'http://localhost:5173/' }, { NODE_ENV: 'production' }, { PORT: 'abc' }, { AI_MAX_REQUESTS: '0' }, { AI_BUDGET_USD: 'NaN' }, { AI_REQUEST_RESERVE_USD: '-1' }]) assert.throws(() => validate({ ...valid, ...change }));
  assert.doesNotThrow(() => validate({ ...valid, NODE_ENV: 'production', CLIENT_ORIGIN: 'https://example.com' }));
});
test('production rejects local origins, test bypass and unsafe proxy/DNS configuration', () => {
  const production = { ...valid, NODE_ENV: 'production', CLIENT_ORIGIN: 'https://risetogether.example', TRUST_PROXY_HOPS: '1' };
  assert.doesNotThrow(() => validate(production));
  for (const change of [{ CLIENT_ORIGIN: undefined }, { CLIENT_ORIGIN: 'https://localhost' }, { CLIENT_ORIGIN: 'https://127.0.0.1' }, { CLIENT_ORIGIN: 'https://[::1]' }, { CLIENT_ORIGIN: 'not-a-url' }, { AI_DEV_TEST_MODE: 'true' }, { TRUST_PROXY_HOPS: 'true' }, { TRUST_PROXY_HOPS: '4' }, { DNS_SERVERS: 'bad-resolver' }, { DNS_SERVERS: '' }, { JOBS_PROVIDER: 'unknown' }]) assert.throws(() => validate({ ...production, ...change }));
});
test('hosting uses system DNS unless the operator explicitly configures valid resolvers', () => {
  const calls = [], dns = { setServers: value => calls.push(value) };
  configureDns({}, dns);
  assert.deepEqual(calls, []);
  const env = { ...valid, DNS_SERVERS: '8.8.8.8, 2001:4860:4860::8888' };
  validate(env); configureDns(env, dns);
  assert.deepEqual(calls, [['8.8.8.8', '2001:4860:4860::8888']]);
});
test('private application key is optional until use but invalid configured keys fail startup', () => {
  assert.doesNotThrow(() => validate({ ...valid, APPLICATION_DATA_KEY: Buffer.alloc(32, 1).toString('base64') }));
  for (const value of ['', 'secret', Buffer.alloc(31).toString('base64')]) assert.throws(() => validate({ ...valid, APPLICATION_DATA_KEY: value }), /32-byte key/);
});


test('portfolio database and provider configuration fail closed', () => {
  const prod = { ...valid, NODE_ENV: 'production', CLIENT_ORIGIN: 'https://portfolio.example' };
  const demo = { ...prod, PORTFOLIO_MODE: 'true', JOBS_PROVIDER: 'demo', MONGODB_DB_NAME: 'risetogether_demo' };
  validate(demo);
  for (const db of [undefined, 'test', 'TEST', 'risetogether_demo', 'bad.name']) assert.throws(() => validate({ ...prod, MONGODB_DB_NAME: db }));
  for (const change of [{ MONGODB_DB_NAME: 'risetogether_prod' }, { REALTIME_ENABLED: 'true' }, { JOBS_PROVIDER: 'adzuna' },
    { AI_DEV_TEST_MODE: 'true' }, { DEMO_LIVE_AI: 'true' }, { PORTFOLIO_MODE: 'yes' }]) assert.throws(() => validate({ ...demo, ...change }));
});
