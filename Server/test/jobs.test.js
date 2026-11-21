const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../testSupport/platformFixture.cjs');
let fixture, cookie, other;
async function request(path, method = 'GET', session = cookie) {
  return fetch(`${fixture.base}/api/jobs${path}`, { method, headers: session ? { Cookie: session } : {} });
}
before(async () => {
  process.env.JOBS_PROVIDER = 'demo';
  fixture = await start();
  async function register(email) {
    const response = await fetch(fixture.base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Job Student', email, password: 'University123!' }) });
    assert.equal(response.status, 201); return response.headers.get('set-cookie').split(';')[0];
  }
  cookie = await register('jobs@example.com'); other = await register('other-jobs@example.com');
});
after(async () => fixture.close());
test('jobs require authentication and honestly expose at least 15 fictional listings', async () => {
  for (const [path, method] of [['', 'GET'], ['/saved', 'GET'], ['/demo-1', 'GET'], ['/saved/demo-1', 'PUT'], ['/saved/demo-1', 'DELETE']]) assert.equal((await request(path, method, null)).status, 401);
  const data = await (await request('')).json();
  assert.equal(data.mode, 'demo'); assert.ok(data.jobs.length >= 15);
  assert.equal(new Set(data.jobs.map(job => job.id)).size, data.jobs.length);
  for (const job of data.jobs) { assert.equal(job.source, 'demo'); assert.equal(job.applicationUrl, null); assert.ok(job.qualifications.length && job.skills.length && job.description); }
});
test('keyword, company, location, employment and experience filters combine correctly', async () => {
  for (const q of ['python', 'PYTHON', 'Example Lowveld']) {
    const data = await (await request('?q=' + encodeURIComponent(q))).json(); assert.ok(data.jobs.some(job => job.id === 'demo-14'));
  }
  const query = new URLSearchParams({ q: 'data', location: 'Cape Town', employmentType: 'Internship', experienceLevel: 'Student / Intern' });
  assert.deepEqual((await (await request('?' + query)).json()).jobs.map(job => job.id), ['demo-6']);
  for (const [key, value] of [['location', 'Durban'], ['employmentType', 'Part-time'], ['experienceLevel', 'Graduate']]) {
    const { jobs } = await (await request('?' + new URLSearchParams({ [key]: value }))).json(); assert.ok(jobs.length); assert.ok(jobs.every(job => job[key] === value));
  }
  assert.deepEqual((await (await request('?q=zzzz-no-match')).json()).jobs, []);
  assert.equal((await request('?q[x]=bad')).status, 422);
  assert.equal((await request('?q=' + 'x'.repeat(201))).status, 422);
});
test('details and missing jobs return appropriate results', async () => {
  const { job } = await (await request('/demo-1')).json(); assert.equal(job.title, 'Junior Software Developer'); assert.ok(job.description.includes('fictional'));
  assert.equal((await request('/missing')).status, 404);
});
test('saving is idempotent and scoped to the signed-in account', async () => {
  assert.equal((await request('/saved/demo-1', 'PUT')).status, 200);
  assert.equal((await request('/saved/demo-1', 'PUT')).status, 200);
  assert.deepEqual((await (await request('/saved')).json()).jobIds, ['demo-1']);
  assert.deepEqual((await (await request('/saved', 'GET', other)).json()).jobIds, []);
  await request('/saved/demo-1', 'DELETE', other);
  assert.deepEqual((await (await request('/saved')).json()).jobIds, ['demo-1']);
  assert.equal((await request('/saved/missing', 'PUT')).status, 404);
  await request('/saved/demo-1', 'DELETE'); assert.deepEqual((await (await request('/saved')).json()).jobIds, []);
});
test('saved-job database failures return safe recoverable errors', async () => {
  const SavedJob = require('../models/SavedJob'), original = SavedJob.find;
  SavedJob.find = () => { throw new Error('private database details') };
  try { const response = await request('/saved'); assert.equal(response.status, 503); assert.ok(!(await response.text()).includes('private database')) } finally { SavedJob.find = original; }
  assert.equal((await request('')).status, 200, 'search remains independent of saved-job storage');
});
