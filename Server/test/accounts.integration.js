const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../testSupport/demoFixture.cjs');

test('private accounts remain isolated on a disposable database with real cookies and password hashes', async t => {
  const server = await start({ portfolio: false });
  t.after(server.close);
  const send = (path, cookie = '', body, method = body ? 'POST' : 'GET') => fetch(server.base + '/api/' + path,
    { method, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const first = { name: 'First Example', email: 'one@example.org', password: 'mock-password-for-test', role: 'admin' };
  const second = { ...first, name: 'Second Example', email: 'two@example.org' };
  const a = await send('auth/register', '', first);
  assert.equal(a.status, 201);
  assert.equal((await a.json()).user.role, 'seeker');
  assert.match(a.headers.get('set-cookie'), /HttpOnly/);
  const cookie = a.headers.get('set-cookie').split(';')[0];
  const b = await send('auth/register', '', second);
  const other = b.headers.get('set-cookie').split(';')[0];
  assert.equal((await send('recruitment/vacancies', cookie)).status, 403);
  assert.equal((await send('workspace/profile', cookie, { education: 'Diploma', goals: 'Developer' }, 'PUT')).status, 200);
  assert.equal((await (await send('workspace', other)).json()).workspace, null);
  assert.equal((await send('auth/logout', cookie, {})).status, 200);
  assert.equal((await send('auth/me', cookie)).status, 401);
  assert.equal((await send('auth/me', other)).status, 200);
  const login = await send('auth/login', '', { email: first.email, password: first.password });
  assert.equal(login.status, 200);
  assert.equal((await (await send('workspace', login.headers.get('set-cookie').split(';')[0])).json()).workspace.profile.goals, 'Developer');
});
