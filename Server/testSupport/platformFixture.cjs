// In-memory MongoDB adapters and mocked AI: never loads .env or calls providers.
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const SavedResult = require('../models/SavedResult');
const SavedJob = require('../models/SavedJob');
const career = require('../services/careerCoach');
const cv = require('../services/cvCoach');
const interview = require('../services/interviewCoach');
const usage = require('../services/aiUsage');
const clone = value => value == null ? value : structuredClone(value);
const query = value => ({ select: () => query(value), session: () => query(value), sort: () => query(value), limit: count => query(Array.isArray(value) ? value.slice(0, count) : value), lean: async () => clone(value), then: (yes, no) => Promise.resolve(clone(value)).then(yes, no) });
async function start() {
  process.env.JWT_SECRET = 'test-only-platform-fixture-secret-with-32-characters';
  process.env.OPENAI_API_KEY = 'mock-provider-no-network';
  process.env.REALTIME_ENABLED = 'false';
  process.env.APPLICATION_DATA_KEY = Buffer.alloc(32, 7).toString('base64');
  const users = new Map(), workspaces = new Map(), results = new Map(), originals = [];
  let id = 0;
  const savedJobs = new Map();
  function mock(target, key, value) { originals.push(() => { target[key] = value }); target[key] = value }
  const nextId = () => (++id).toString(16).padStart(24, '0');
  const applicationCollections = require('./applicationFixture.cjs').install({ mock, nextId });
  mock(SavedJob, 'findOne', filter => query([...savedJobs.values()].find(item => item.user === filter.user && item.jobId === filter.jobId) || null));
  mock(SavedJob, 'find', filter => query([...savedJobs.values()].filter(item => item.user === filter.user)));
  mock(SavedJob, 'updateOne', async (filter, update) => { savedJobs.set(`${filter.user}:${filter.jobId}`, clone({ ...filter, ...update.$setOnInsert })); return { acknowledged: true } });
  mock(SavedJob, 'deleteOne', async filter => { savedJobs.delete(`${filter.user}:${filter.jobId}`); return { acknowledged: true } });
  mock(User, 'create', async data => { if ([...users.values()].some(u => u.email === data.email)) throw Object.assign(new Error(), { code: 11000 }); const user = { ...data, id: nextId(), createdAt: new Date() }; users.set(user.id, user); return user });
  mock(User, 'findOne', filter => query([...users.values()].find(u => u.email === filter.email)));
  mock(User, 'findById', async id => clone(users.get(id)));
  mock(User, 'updateOne', async (filter, update) => { const user = users.get(filter._id); if (user && (user.sessionVersion ?? 0) === (filter.sessionVersion ?? 0)) user.sessionVersion = (user.sessionVersion ?? 0) + update.$inc.sessionVersion; return { acknowledged: true } });
  mock(Workspace, 'findOne', filter => query(workspaces.get(filter.user) || null));
  mock(Workspace, 'findOneAndUpdate', (filter, update, options) => {
    const current = clone(workspaces.get(filter.user)) || (options?.upsert ? { user: filter.user } : null);
    if (!current) return query(null);
    for (const key of Object.keys(filter)) if (key.startsWith('roadmap.steps.') && !current.roadmap?.steps[+key.split('.')[2]]) return query(null);
    for (const [key, value] of Object.entries(update.$set)) {
      if (key.startsWith('roadmap.steps.')) current.roadmap.steps[+key.split('.')[2]].completed = value;
      else current[key] = clone(value);
    }
    workspaces.set(filter.user, current); return query(current);
  });
  mock(SavedResult, 'create', async data => { const result = { ...clone(data), id: nextId(), createdAt: new Date() }; result._id = result.id; results.set(result.id, result); return result });
  mock(SavedResult, 'find', filter => query([...results.values()].filter(r => r.user === filter.user).reverse()));
  mock(SavedResult, 'findOneAndDelete', async filter => { const r = results.get(filter._id); if (r?.user !== filter.user) return null; results.delete(filter._id); return r });
  mock(SavedResult, 'aggregate', async pipeline => {
    const user = String(pipeline[0].$match.user), counts = {};
    for (const r of results.values()) if (r.user === user) counts[r.kind] = (counts[r.kind] || 0) + 1;
    return Object.entries(counts).map(([_id, count]) => ({ _id, count }));
  });
  mock(usage, 'reserve', async () => ({ allowed: true }));
  mock(usage, 'budgetSnapshot', async () => ({ fitsVoiceAndFeedback: true }));
  mock(career, 'chat', async () => ({ reply: 'Explore junior developer roles. Practise JavaScript with a small project and verify entry requirements.' }));
  mock(cv, 'analyze', async () => ({ analysis: { professionalSummary: 'Describe your project contribution.', strengths: ['Project experience'], improvements: ['Add evidence'], jobKeywords: [], skillGaps: ['Testing'], formatting: ['Use clear headings'], rewrittenBullets: [], nextSteps: ['Build a testing example'] } }));
  mock(interview, 'generateQuestions', async () => ({ questions: ['Tell me about yourself.', 'Describe a project.', 'How do you solve problems?', 'How do you work in a team?', 'What would you like to learn?'] }));
  mock(interview, 'evaluate', async () => ({ evaluation: { overallScore: 70, answers: Array.from({ length: 5 }, (_, i) => ({ questionNumber: i + 1, score: 70, feedback: 'Explain the outcome with a specific example.' })), strengths: ['Clear structure'], improvements: ['Add evidence'], recommendations: ['Practise examples'] } }));
  const app = require('../app');
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)) });
  return { base: `http://127.0.0.1:${server.address().port}`, users, applicationCollections, workspaces, results, async close() { await new Promise(resolve => server.close(resolve)); originals.reverse().forEach(restore => restore()) } };
}
module.exports = { start };
