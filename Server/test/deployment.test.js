const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
process.env.TRUST_PROXY_HOPS = '1';
const app = require('../app');
test('readiness follows database availability and API errors never become HTML', async () => {
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const previous = mongoose.connection.readyState;
  try {
    assert.equal(app.get('trust proxy'), 1);
    for (const [state, status] of [[0, 503], [1, 200], [2, 503], [3, 503]]) {
      mongoose.connection.readyState = state;
      const response = await fetch(base + '/api/ready');
      assert.equal(response.status, status);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), { status: status === 200 ? 'ready' : 'unavailable' });
    }
    const missing = await fetch(base + '/api/no-such-endpoint');
    assert.equal(missing.status, 404);
    assert.match(missing.headers.get('content-type'), /application\/json/);
  } finally { mongoose.connection.readyState = previous; await new Promise(resolve => server.close(resolve)); }
});
