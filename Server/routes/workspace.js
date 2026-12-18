const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const { rateLimit } = require('express-rate-limit');
const Workspace = require('../models/Workspace');
const SavedResult = require('../models/SavedResult');
const roadmap = require('../services/roadmap');
const cv = require('../services/cvCoach');
const interview = require('../services/interviewCoach');
const router = express.Router();
router.use(auth);
router.use(rateLimit({ windowMs: 60000, limit: 120, keyGenerator: req => String(req.user.id), standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many workspace requests. Please wait a minute.' } }));
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const fields = ['education', 'interests', 'skills', 'experience', 'goals', 'constraints'];
const object = (data, keys) => data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).every(key => keys.includes(key));
const text = (data, min, max) => typeof data === 'string' && data.trim().length >= min && data.length <= max;
router.get('/', async (req, res) => {
  const workspace = await Workspace.findOne({ user: req.user.id }).select('-user -__v').lean();
  res.json({ workspace });
});
router.put('/profile', async (req, res) => {
  if (!object(req.body, fields) || fields.some(key => !text(req.body[key] ?? '', ['goals', 'education'].includes(key) ? 2 : 0, 1000))) return res.status(422).json({ message: 'Enter education and a career goal (2–1,000 characters). Other profile fields allow up to 1,000 characters.' });
  const profile = Object.fromEntries(fields.map(key => [key, (req.body[key] || '').trim()]));
  const workspace = await Workspace.findOneAndUpdate({ user: req.user.id }, { $set: { profile }, ...(req.demo && { $setOnInsert: { demoExpiry: req.demo.expiresAt } }) }, { upsert: true, returnDocument: 'after', runValidators: true }).select('-user -__v');
  res.json({ workspace });
});
router.post('/roadmap', async (req, res) => {
  if (!object(req.body, ['target', 'skills']) || !text(req.body.target, 2, 120) || !Array.isArray(req.body.skills) || req.body.skills.length < 1 || req.body.skills.length > 5 || req.body.skills.some(skill => !text(skill, 2, 80))) return res.status(422).json({ message: 'Enter a target role (2–120 characters) and 1–5 skills (2–80 characters each).' });
  const plan = roadmap.generate(req.body.target.trim(), [...new Set(req.body.skills.map(skill => skill.trim()))]);
  const workspace = await Workspace.findOneAndUpdate({ user: req.user.id }, { $set: { roadmap: plan }, ...(req.demo && { $setOnInsert: { demoExpiry: req.demo.expiresAt } }) }, { upsert: true, returnDocument: 'after', runValidators: true }).select('-user -__v');
  res.status(201).json({ workspace });
});
router.patch('/roadmap/steps/:index', async (req, res) => {
  if (!/^\d$/.test(req.params.index) || !object(req.body, ['completed']) || typeof req.body.completed !== 'boolean') return res.status(422).json({ message: 'Choose a valid step and completion status.' });
  const path = `roadmap.steps.${req.params.index}`;
  const workspace = await Workspace.findOneAndUpdate({ user: req.user.id, [path]: { $exists: true } }, { $set: { [`${path}.completed`]: req.body.completed } }, { returnDocument: 'after' }).select('-user -__v');
  if (!workspace) return res.status(404).json({ message: 'Learning step not found.' });
  res.json({ workspace });
});
router.get('/results', async (req, res) => {
  const results = await SavedResult.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(30).select('-user -__v').lean();
  res.json({ results });
});
router.post('/results', async (req, res) => {
  const data = req.body;
  if (!object(data, ['kind', 'result']) || !(
    (data.kind === 'cv' && cv.matches(data.result)) ||
    (data.kind === 'interview' && interview.matchesEvaluation(data.result)) ||
    (data.kind === 'career' && object(data.result, ['reply']) && text(data.result.reply, 1, 12000))
  )) return res.status(422).json({ message: 'Provide valid career, CV or interview feedback to save.' });
  const result = await SavedResult.create({ user: req.user.id, kind: data.kind, result: data.result, ...(req.demo && { demoExpiry: req.demo.expiresAt }) });
  res.status(201).json({ result: { _id: result.id, kind: result.kind, result: result.result, createdAt: result.createdAt } });
});
router.delete('/results/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(404).json({ message: 'Saved result not found.' });
  const result = await SavedResult.findOneAndDelete({ _id: req.params.id, user: req.user.id });
  if (!result) return res.status(404).json({ message: 'Saved result not found.' });
  res.json({ message: 'Saved result deleted.' });
});
router.get('/analytics', async (req, res) => {
  const [counts, workspace] = await Promise.all([
    SavedResult.aggregate([{ $match: { user: new mongoose.Types.ObjectId(req.user.id) } }, { $group: { _id: '$kind', count: { $sum: 1 } } }]),
    Workspace.findOne({ user: req.user.id }).lean(),
  ]);
  const saved = { career: 0, cv: 0, interview: 0 };
  for (const item of counts) saved[item._id] = item.count;
  const steps = workspace?.roadmap?.steps || [];
  const summary = req.demo ? { jobs: await require('../models/SavedJob').countDocuments({ user: req.demo._id }),
    applications: require('../services/demoData').applications(req.demo.createdAt).length } : undefined;
  res.json({ summary, saved, learning: { total: steps.length, completed: steps.filter(step => step.completed).length }, profileComplete: Boolean(workspace?.profile?.education && workspace?.profile?.goals) });
});
module.exports = router;
