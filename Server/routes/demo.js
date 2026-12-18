const router = require('express').Router();
const { randomBytes, createHash } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const demo = require('../services/demoSession');
const samples = require('../services/demoData');
const interview = require('./interviewCoach');
const career = require('../services/careerCoach');
const cv = require('../services/cvCoach');
const coach = require('../services/interviewCoach');
const cookie = 'rt_demo';
const options = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' };
const hash = value => createHash('sha256').update(value).digest('hex');
const unavailable = (_req, res) => res.status(403).json({ message: 'This action is unavailable in the fictional demo.' });
async function start(res, previous) {
  const value = randomBytes(32).toString('hex');
  const session = await demo.seed(hash(value), previous);
  if (!session) return res.status(409).json({ message: 'Wait for the current request to finish, then reset.' });
  res.cookie(cookie, value, { ...options, expires: session.expiresAt }).json({ user: demo.user(session) });
}
router.post('/demo/start', rateLimit({ windowMs: 3600000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { message: 'Demo session limit reached for this network. Try again in an hour.' } }), async (req, res) => {
  const existing = await demo.Session.findOne({ token: hash(req.cookies[cookie] || ''), expiresAt: { $gt: new Date() } });
  if (existing) return res.json({ user: demo.user(existing) });
  await start(res);
});
router.use('/auth/register', unavailable);
router.use('/auth/login', unavailable);
router.use(async (req, res, next) => {
  const token = req.cookies[cookie];
  if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) {
    req.demo = await demo.Session.findOne({ token: hash(token), expiresAt: { $gt: new Date() } });
  }
  if (!req.demo) return res.status(401).json({ message: 'Start a new demo to continue.' });
  req.user = demo.user(req.demo);
  next();
});
router.get('/auth/me', (req, res) => res.json({ user: req.user }));
router.post('/auth/logout', async (req, res) => {
  await demo.Session.deleteOne({ _id: req.demo._id });
  res.clearCookie(cookie, options).json({ message: 'Demo ended.' });
});
router.post('/demo/reset', rateLimit({ windowMs: 60000, limit: 5, message: { message: 'Please wait one minute before resetting again.' } }),
  (req, res) => start(res, req.demo));
router.get('/ai/dev-test-mode', (_req, res) => res.json({ active: false }));
router.get('/ai/interview-coach/realtime/configuration', (_req, res) => res.json({ available: false, enabled: false, message: 'Live voice is unavailable in the demo. Choose Text Mode.' }));
router.use('/workspace', require('./workspace'));
router.use('/jobs', require('./jobs'));
router.get('/cvs', (_req, res) => res.json({ cvs: [] }));
router.get('/applications', (req, res) => res.json({ applications: samples.applications(req.demo.createdAt) }));
router.get('/applications/external/list', (req, res) => res.json({ opportunities: [{ _id: 'sample', title: 'Web Developer', employer: 'Example Studio', status: 'Saved for follow-up', createdAt: req.demo.createdAt }] }));
router.get('/applications/:id', (req, res) => {
  const application = samples.applications(req.demo.createdAt).find(item => item._id === req.params.id);
  if (!application) return res.status(404).json({ message: 'Sample application not found.' });
  res.json({ application });
});

async function generate(operation, req) {
  if (operation === 'career') {
    const { reply } = await career.chat(req.careerConversation);
    if (typeof reply === 'string' && reply.trim()) return { reply };
  } else if (operation === 'cv') {
    const { analysis } = await cv.analyze(req.cvInput);
    if (cv.matches(analysis) && analysis.rewrittenBullets.every(item => req.cvInput.cv.includes(item.original))) return { analysis };
  } else if (operation === 'questions') {
    const { questions } = await coach.generateQuestions(req.interviewInput);
    if (coach.matchesQuestions({ questions })) return { questions };
  } else {
    const { evaluation } = await coach.evaluate(req.interviewInput);
    if (coach.matchesEvaluation(evaluation)) {
      evaluation.overallScore = Math.round(evaluation.answers.reduce((sum, answer) => sum + answer.score, 0) / 5);
      return { evaluation };
    }
  }
  throw new Error('Invalid demo response');
}
const examples = { career: { reply: samples.conversation[3].content }, cv: { analysis: samples.analysis },
  questions: { questions: samples.questions }, evaluate: { evaluation: samples.evaluation } };
function respond(operation) {
  return async (req, res) => {
    if (operation === 'career' && !req.careerConversation) return unavailable(req, res);
    let reservation, result;
    try {
      if (demo.live()) reservation = await demo.reserve(req.demo._id);
      if (reservation && !res.destroyed && reservation.expiresAt > new Date()) result = await generate(operation, req);
    } catch {
      // Never retry ambiguous provider failures. Keep the conservative spend reservation.
      console.warn('Demo AI unavailable. Serving an example.');
    } finally {
      if (reservation) await demo.Session.updateOne({ _id: req.demo._id, pending: reservation.pending }, { $unset: { pending: 1 } });
    }
    if (res.destroyed) return;
    const current = await demo.Session.findOne({ _id: req.demo._id, expiresAt: { $gt: new Date() } });
    if (!current) return res.status(401).json({ message: 'Demo ended.' });
    const data = { ...(result || examples[operation]), demoSource: result ? 'live' : 'sample', remaining: 4 - current.used };
    if (operation === 'questions') data.interviewToken = jwt.sign({ setup: req.interviewInput, questions: data.questions }, interview.signingKey(),
      { subject: req.demo.id, audience: 'interview-coach', issuer: 'RiseTogether', expiresIn: '30m', algorithm: 'HS256' });
    res.json(data);
  };
}
router.post('/ai/career-coach', require('./careerCoach').validateRequest, respond('career'));
router.post('/ai/cv-coach', require('./cvCoach').validate, respond('cv'));
router.post('/ai/interview-coach/questions', interview.validateQuestions, respond('questions'));
router.post('/ai/interview-coach/evaluate', interview.validateEvaluation, respond('evaluate'));
router.use(unavailable);
module.exports = Object.assign(router, { prepare: demo.prepare });
