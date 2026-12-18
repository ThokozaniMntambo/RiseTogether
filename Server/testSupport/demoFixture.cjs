const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
async function start({ portfolio = true } = {}) {
  const dbName = portfolio ? "risetogether_demo" : "risetogether_test";
  Object.assign(process.env, { PORTFOLIO_MODE: String(portfolio), MONGODB_DB_NAME: dbName, JOBS_PROVIDER: 'demo',
    JWT_SECRET: require('node:crypto').randomBytes(32).toString('hex'), AI_DEV_TEST_MODE: 'false', REALTIME_ENABLED: 'false',
    OPENAI_API_KEY: '', DEMO_LIVE_AI: 'false', AI_MAX_REQUESTS: '6', AI_BUDGET_USD: '0.50', AI_REQUEST_RESERVE_USD: '0.10' });
  const rs = await MongoMemoryReplSet.create({ binary: { version: '8.0.19' }, replSet: { count: 1, ip: '127.0.0.1' } });
  let server;
  async function close() {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await rs.stop();
  }
  try {
    const app = require('../app');
    await mongoose.connect(rs.getUri(), { dbName });
    if (portfolio) await require('../routes/demo').prepare();
    else await require('../models/User').init();
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    return { base: 'http://127.0.0.1:' + server.address().port, close };
  } catch (error) { await close(); throw error; }
}
module.exports = { start };
