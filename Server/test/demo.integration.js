const test = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('../testSupport/demoFixture.cjs');

test('portfolio HTTP isolation, expiry and atomic AI reservations on disposable MongoDB', async t => {
  const fixture = await start();
  t.after(fixture.close);
  const { Session, Budget } = require('../services/demoSession');
  const career = require('../services/careerCoach');
  const calls = [];
  for (const [service, method] of [[career,'chat'], [require('../services/cvCoach'),'analyze'],
    [require('../services/interviewCoach'),'generateQuestions'], [require('../services/interviewCoach'),'evaluate']]) {
    t.mock.method(service, method, async () => { calls.push(method); throw Error('Simulated provider failure'); });
  }
  async function request(cookie, path, body, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch(fixture.base + '/api/' + path, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    assert.equal(response.status, status, path + ' ' + data.message);
    return { ...data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  const a = await request('', 'demo/start', {}), b = await request('', 'demo/start', {});
  assert.notEqual(a.user.id, b.user.id);
  assert.equal(a.user.name, 'Naledi Mokoena');
  assert.ok(Math.abs(Date.parse(a.user.demo.expiresAt) - Date.now() - 1800000) < 10000);
  const first = (...args) => request(a.cookie, ...args);
  const other = (...args) => request(b.cookie, ...args);
  await request('', 'workspace', undefined, 401);
  for (const path of ['auth/register','auth/login','applications','recruitment/vacancies','ai/interview-coach/realtime/sessions','cv-upload']) await first(path, {}, 403);
  const analytics = await first('workspace/analytics');
  assert.deepEqual(analytics.summary, { jobs: 6, applications: 3 });
  assert.equal(analytics.learning.completed, 3);
  assert.equal((await first('applications')).applications.length, 3);
  const id = (await first('workspace/results')).results[0]._id;
  await other('workspace/results/' + id, undefined, 404, 'DELETE');
  await first('workspace/roadmap/steps/0', { completed: false }, 200, 'PATCH');
  assert.equal((await first('workspace/analytics')).learning.completed, 2);
  assert.equal((await other('workspace/analytics')).learning.completed, 3);
  await first('jobs/saved/demo-1', undefined, 200, 'DELETE');
  assert.equal((await other('jobs/saved')).jobIds.length, 6);
  const chat = () => first('ai/career-coach', { message: 'Where should I start?', history: [] });
  assert.equal((await chat()).demoSource, 'sample');
  assert.equal((await first('ai/cv-coach', { cv: a.user.demo.cv })).demoSource, 'sample');
  const q = await first('ai/interview-coach/questions', { jobTitle: 'Developer', interviewType: 'Technical' });
  assert.equal(q.questions.length, 5);
  const answers = { interviewToken: q.interviewToken, answers: Array(5).fill('Practice answer') };
  await other('ai/interview-coach/evaluate', answers, 422);
  assert.equal((await first('ai/interview-coach/evaluate', answers)).evaluation.overallScore, 80);
  assert.deepEqual(calls, []);
  assert.equal((await Budget.findOne()).count, 0);
  process.env.DEMO_LIVE_AI = 'true';
  let release;
  const started = Promise.withResolvers();
  career.chat.mock.mockImplementationOnce(async () => {
    calls.push('blocked'); started.resolve();
    return new Promise(resolve => { release = () => resolve({ reply: 'Mock feedback' }); });
  });
  const active = chat();
  await started.promise;
  assert.equal((await chat()).demoSource, 'sample');
  await first('demo/reset', {}, 409);
  assert.equal(calls.length, 1);
  release();
  assert.equal((await active).demoSource, 'live');
  for (let i = 0; i < 4; i++) assert.equal((await chat()).demoSource, 'sample');
  assert.equal(calls.length, 4);
  const reset = await first('demo/reset', {});
  assert.equal(reset.user.demo.remaining, 0);
  assert.equal(reset.user.demo.expiresAt, a.user.demo.expiresAt);
  assert.equal((await request(reset.cookie, 'workspace/analytics')).learning.completed, 3);
  await first('workspace', undefined, 401);
  const c = await request('', 'demo/start', {});
  const ask = cookie => request(cookie, 'ai/career-coach', { message: 'Test', history: [] });
  await Promise.all([ask(b.cookie), ask(c.cookie)]);
  assert.equal(calls.length, 5);
  assert.equal((await Budget.findOne()).micros, 500000);
  process.env.AI_BUDGET_USD = '1';
  process.env.AI_MAX_REQUESTS = '5';
  await ask(c.cookie);
  assert.equal(calls.length, 5);
  await Session.updateOne({ _id: b.user.id }, { expiresAt: new Date(0) });
  await other('auth/me', undefined, 401);
  await request(reset.cookie, 'auth/logout', {});
  await request(reset.cookie, 'workspace', undefined, 401);
  await request('', 'demo/start', {});
  await request('', 'demo/start', {});
  await request('', 'demo/start', {}, 429);
});
