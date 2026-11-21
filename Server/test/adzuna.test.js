const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createAdzuna, normalize } = require('../services/adzuna');
const { start } = require('../testSupport/platformFixture.cjs');
const raw = { id: '123', title: '<b>Software Developer</b>', description: 'Graduate software role', company: { display_name: 'Real Company' }, location: { display_name: 'Johannesburg' }, redirect_url: 'https://www.adzuna.co.za/jobs/land/ad/123?source=api', created: '2026-11-01T12:00:00Z', contract_time: 'full_time', salary_min: 300000, salary_is_predicted: '1' };
const response = (results = [raw], count = 25) => ({ ok: true, status: 200, json: async () => ({ results, count }) });
let fixture, cookie, originalFetch;
before(async () => {
  process.env.JOBS_PROVIDER = 'adzuna'; process.env.ADZUNA_APP_ID = 'test-id'; process.env.ADZUNA_APP_KEY = 'test-key';
  fixture = await start();
  const result = await fetch(fixture.base + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Live Student', email: 'live@example.com', password: 'University123!' }) });
  cookie = result.headers.get('set-cookie').split(';')[0]; originalFetch = global.fetch;
});
after(async () => { global.fetch = originalFetch; await fixture.close(); });
function request(path, method = 'GET') { return originalFetch(fixture.base + '/api/jobs' + path, { method, headers: { Cookie: cookie } }); }
test('valid data, keyword/location/type/experience and pagination forwarded server-side; caches requests', async () => {
  let calls = 0;
  const service = createAdzuna({ fetchImpl: async url => {
    calls++; const parsed = new URL(url); assert.equal(parsed.pathname, '/v1/api/jobs/za/search/2');
    assert.equal(parsed.searchParams.get('what'), 'Data Analyst graduate'); assert.equal(parsed.searchParams.get('where'), 'Cape Town'); assert.equal(parsed.searchParams.get('full_time'), '1');
    return response();
  } });
  const filters = { q: 'Data Analyst', location: 'Cape Town', employmentType: 'Full-time', experienceLevel: 'Graduate', page: '2' };
  const data = await service.search(filters); await service.search(filters);
  assert.equal(calls, 1); assert.equal(data.mode, 'adzuna'); assert.equal(data.page, 2); assert.equal(data.hasMore, true);
  assert.equal(data.jobs[0].id, 'adzuna-123'); assert.equal(data.jobs[0].title, 'Software Developer'); assert.equal(service.get('adzuna-123').source, 'adzuna');
  assert.ok(!JSON.stringify(data).includes('test-key'));
});
test('missing credentials fails without calling network or returning demo jobs', async () => {
  const key = process.env.ADZUNA_APP_KEY; delete process.env.ADZUNA_APP_KEY;
  try { await assert.rejects(createAdzuna({ fetchImpl: () => assert.fail('network not expected') }).search(), /not configured/); }
  finally { process.env.ADZUNA_APP_KEY = key; }
});
test('timeouts and rate limiting are safe and recoverable; rate limit cooldown avoids requests', async () => {
  const service = createAdzuna({ timeoutMs: 5, fetchImpl: (_url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('private request URL')))) });
  await assert.rejects(service.search(), /timed out/);
  let calls = 0, time = 1;
  const limited = createAdzuna({ now: () => time, fetchImpl: async () => { calls++; return { ok: false, status: 429 } } });
  await assert.rejects(limited.search(), e => e.status === 429);
  await assert.rejects(limited.search({ q: 'different' }), e => e.status === 429); assert.equal(calls, 1);
  time += 60001; await assert.rejects(limited.search(), e => e.status === 429); assert.equal(calls, 2);
});
test('invalid data and unsafe URLs are rejected; missing fields are not fabricated', async () => {
  for (const url of ['javascript:alert(1)', 'https://adzuna.co.za.evil.com/jobs', 'https://user:password@adzuna.co.za/jobs', 'https://localhost/jobs']) assert.equal(normalize({ ...raw, redirect_url: url }), null);
  const job = normalize({ id: '1', title: 'IT Support', redirect_url: raw.redirect_url });
  assert.equal(job.company, ''); assert.equal(job.salaryMin, null); assert.equal(job.publishedAt, null); assert.deepEqual(job.skills, []);
  await assert.rejects(createAdzuna({ fetchImpl: async () => ({ ok: true, json: async () => ({ results: {} }) }) }).search(), /invalid response/);
  await assert.rejects(createAdzuna({ fetchImpl: async () => { throw new Error('secret credentials') } }).search(), e => !e.message.includes('secret'));
});
test('live routes, details, snapshots, saving/removing, provider switching and invalid inputs', async () => {
  global.fetch = async (url, config) => String(url).startsWith('https://api.adzuna.com/') ? response() : originalFetch(url, config);
  try {
    const result = await request('?q=Software+Developer&location=Johannesburg'); assert.equal(result.status, 200);
    const data = await result.json(); assert.equal(data.mode, 'adzuna'); assert.equal(data.jobs[0].source, 'adzuna');
    assert.equal((await request('/adzuna-123')).status, 200);
    assert.equal((await request('/saved/adzuna-123', 'PUT')).status, 200);
    assert.equal((await request('/saved/adzuna-123', 'PUT')).status, 200);
    assert.deepEqual((await (await request('/saved')).json()).jobIds, ['adzuna-123']);
    assert.equal((await (await request('?saved=1')).json()).jobs[0].applicationUrl, raw.redirect_url);
    const provider = require('../services/jobs'), originalGet = provider.get;
    provider.get = () => undefined; // Simulate a process restart / expired live record cache.
    try {
      assert.equal((await (await request('?saved=1')).json()).jobs[0].id, 'adzuna-123');
      assert.equal((await (await request('/adzuna-123')).json()).job.applicationUrl, raw.redirect_url);
    } finally { provider.get = originalGet; }

    process.env.JOBS_PROVIDER = 'demo';
    assert.equal((await (await request('')).json()).jobs.length, 18);
    assert.deepEqual((await (await request('?saved=1')).json()).jobs, []);
    assert.equal((await request('/saved/demo-1', 'PUT')).status, 200);
    process.env.JOBS_PROVIDER = 'adzuna';
    assert.equal((await (await request('?saved=1')).json()).jobs.length, 1);
    assert.equal((await request('/saved/demo-1', 'PUT')).status, 404);
    await request('/saved/adzuna-123', 'DELETE'); assert.deepEqual((await (await request('?saved=1')).json()).jobs, []);
    for (const query of ['?page=0', '?page=1.5', '?page=1000', '?employmentType=Unknown', '?location[x]=bad']) assert.equal((await request(query)).status, 422);
    const key = process.env.ADZUNA_APP_KEY; delete process.env.ADZUNA_APP_KEY;
    try { const failed = await request('?q=uncached'); assert.equal(failed.status, 503); assert.match((await failed.json()).message, /not configured/); } finally { process.env.ADZUNA_APP_KEY = key; }
  } finally { global.fetch = originalFetch; process.env.JOBS_PROVIDER = 'adzuna'; }
});
test('concurrent identical requests share one upstream call and cache expires', async () => {
  let calls = 0, time = 1;
  const service = createAdzuna({ now: () => time, fetchImpl: async () => { calls++; await new Promise(resolve => setTimeout(resolve, 5)); return response(); } });
  await Promise.all([service.search(), service.search()]); assert.equal(calls, 1);
  time += 60001; await service.search(); assert.equal(calls, 2);
  time += 30 * 60000 + 1; assert.equal(service.get('adzuna-123'), undefined);
});
