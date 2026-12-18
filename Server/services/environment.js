const { isIP } = require('node:net');
function validate(env = process.env) {
  for (const name of ['PORTFOLIO_MODE', 'DEMO_LIVE_AI']) {
    if (env[name] !== undefined && !['true','false'].includes(env[name])) throw new Error('Invalid ' + name);
  }
  const demo = env.PORTFOLIO_MODE === 'true';
  const db = env.MONGODB_DB_NAME;
  if (db !== undefined && !/^[a-zA-Z0-9_-]{1,63}$/.test(db)) throw new Error('Invalid database name');
  if (env.NODE_ENV === 'production' && (!db || /^test$/i.test(db))) throw new Error('Choose an explicit production database');
  if (demo !== (db === 'risetogether_demo')) throw new Error('Reserve risetogether_demo for portfolio mode');
  if (demo && (env.JOBS_PROVIDER !== 'demo' || env.REALTIME_ENABLED === 'true' || env.AI_DEV_TEST_MODE === 'true')) throw new Error('Portfolio requires fictional jobs and disabled voice and test mode');
  if (env.DEMO_LIVE_AI === 'true' && (!demo || !env.OPENAI_API_KEY?.trim() ||
    ['OPENAI_MODEL','OPENAI_CV_MODEL','OPENAI_INTERVIEW_MODEL'].some(name => env[name] !== 'gpt-4.1-mini') ||
    !env.AI_MAX_REQUESTS || !env.AI_BUDGET_USD || !(Number(env.AI_REQUEST_RESERVE_USD) >= 0.10))) throw new Error('Live demo requires reviewed models and explicit budgets');
  if (env.APPLICATION_DATA_KEY !== undefined) {
    const decoded = Buffer.from(env.APPLICATION_DATA_KEY, 'base64');
    if (decoded.length !== 32 || decoded.toString('base64') !== env.APPLICATION_DATA_KEY) throw new Error('APPLICATION_DATA_KEY must be a base64-encoded 32-byte key.');
  }
  if (!/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI || '') || !env.JWT_SECRET || env.JWT_SECRET.length < 32 || /^(replace-|test-only)/.test(env.JWT_SECRET)) throw new Error('Configure MONGODB_URI and a unique JWT_SECRET of at least 32 characters.');
  let origin;
  try { origin = new URL(env.CLIENT_ORIGIN || 'http://localhost:5173'); }
  catch { throw new Error('CLIENT_ORIGIN must be an exact HTTP(S) origin.'); }
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== (env.CLIENT_ORIGIN || 'http://localhost:5173')) throw new Error('CLIENT_ORIGIN must be an exact HTTP(S) origin without a trailing slash.');
  if (env.NODE_ENV === 'production' && origin.protocol !== 'https:') throw new Error('Production CLIENT_ORIGIN must use HTTPS.');
  if (env.NODE_ENV === 'production') {
    if (!env.CLIENT_ORIGIN || ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) throw new Error('Production CLIENT_ORIGIN must be an explicit public HTTPS origin.');
    if (env.AI_DEV_TEST_MODE === 'true') throw new Error('Disable AI_DEV_TEST_MODE in production.');
  }
  if (env.TRUST_PROXY_HOPS !== undefined && !/^[0-3]$/.test(env.TRUST_PROXY_HOPS)) throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 3.');
  if (env.DNS_SERVERS !== undefined && (!env.DNS_SERVERS.trim() || env.DNS_SERVERS.split(',').some(value => !isIP(value.trim())))) throw new Error('DNS_SERVERS must contain comma-separated IP addresses.');
  if (env.JOBS_PROVIDER !== undefined && !['adzuna', 'demo'].includes(env.JOBS_PROVIDER)) throw new Error('JOBS_PROVIDER must be adzuna or demo.');
  if (env.PORT !== undefined && (!/^\d+$/.test(env.PORT) || +env.PORT < 1 || +env.PORT > 65535)) throw new Error('PORT must be between 1 and 65535.');
  for (const name of ['AI_USER_HOURLY_LIMIT', 'AI_USER_DAILY_LIMIT', 'AI_MAX_REQUESTS']) {
    if (env[name] !== undefined && (!/^\d+$/.test(env[name]) || +env[name] < 1 || +env[name] > 10000)) throw new Error(`Invalid ${name}.`);
  }
  for (const name of ['AI_BUDGET_USD', 'AI_REQUEST_RESERVE_USD']) {
    if (env[name] !== undefined && (!/^\d+(\.\d{1,6})?$/.test(env[name]) || +env[name] <= 0 || !Number.isSafeInteger(Math.round(+env[name] * 1e6)))) throw new Error(`Invalid ${name}.`);
  }
}
function configureDns(env = process.env, dns = require('node:dns')) {
  if (env.DNS_SERVERS?.trim()) dns.setServers(env.DNS_SERVERS.split(',').map(value => value.trim()));
}
function databaseOptions(env = process.env) {
  if (env.NODE_ENV === 'production' || env.PORTFOLIO_MODE === 'true') validate(env);
  return env.MONGODB_DB_NAME ? { dbName: env.MONGODB_DB_NAME } : {};
}
module.exports = { validate, configureDns, databaseOptions };
