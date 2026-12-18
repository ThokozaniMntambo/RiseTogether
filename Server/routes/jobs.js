const router = require('express').Router();
const auth = require('../middleware/auth');
const SavedJob = require('../models/SavedJob');
const provider = require('../services/jobs');
router.use(auth);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.get('/', async (req, res, next) => {
  const keys = ['q', 'location', 'employmentType', 'experienceLevel', 'page', 'saved'];
  if (Object.keys(req.query).some(key => !keys.includes(key)) || keys.some(key => req.query[key] !== undefined && (typeof req.query[key] !== 'string' || req.query[key].length > 200)) || (req.query.page && !/^[1-9]\d{0,2}$/.test(req.query.page)) || (req.query.saved && req.query.saved !== '1')) return res.status(422).json({ message: 'Use text search and valid job filters.' });
  try {
    const mode = provider.mode();
    if (mode === 'adzuna' && ((req.query.employmentType && !require('../services/adzuna').options.employmentType.includes(req.query.employmentType)) || (req.query.experienceLevel && !require('../services/adzuna').options.experienceLevel.includes(req.query.experienceLevel)))) return res.status(422).json({ message: 'Choose a valid job filter.' });
    if (req.query.saved === '1') {
      const items = await SavedJob.find({ user: req.user.id }).lean();
      const demoMatches = mode === 'demo' ? new Set(require('../services/demoJobs').search(req.query).map(job => job.id)) : null;
      const jobs = items.map(item => provider.get(item.jobId) || (mode === 'adzuna' && item.jobId.startsWith('adzuna-') ? item.snapshot : null)).filter(Boolean).filter(job => demoMatches ? demoMatches.has(job.id) : (!req.query.q || [job.title, job.company, job.description].join(' ').toLowerCase().includes(req.query.q.toLowerCase())) && (!req.query.location || job.location.toLowerCase().includes(req.query.location.toLowerCase())) && (!req.query.employmentType || job.employmentType.includes(req.query.employmentType)) && (!req.query.experienceLevel || [job.title, job.description, job.experienceLevel].join(' ').toLowerCase().includes(({ Graduate: 'graduate', 'Entry-level': 'junior', 'Student / Intern': 'intern' })[req.query.experienceLevel] || req.query.experienceLevel.toLowerCase())));
      return res.json({ mode, jobs, options: mode === 'demo' ? require('../services/demoJobs').options : require('../services/adzuna').options, page: 1, total: jobs.length, hasMore: false });
    }
    res.json(await provider.search(req.query));
  } catch (error) { if (error.status) return res.status(error.status).json({ message: error.message }); next(error); }
});
router.get('/saved', async (req, res) => {
  const saved = await SavedJob.find({ user: req.user.id }).select('jobId -_id').lean();
  res.json({ jobIds: saved.map(item => item.jobId) });
});
router.put('/saved/:jobId', async (req, res) => {
  const job = provider.get(req.params.jobId);
  if (!job) return res.status(404).json({ message: 'Job is no longer in the search cache. Search again before saving.' });
  try {
    await SavedJob.updateOne({ user: req.user.id, jobId: job.id }, { $setOnInsert: { user: req.user.id, jobId: job.id, snapshot: job, ...(req.demo && { demoExpiry: req.demo.expiresAt }) } }, { upsert: true, runValidators: true });
  } catch (error) { if (error.code !== 11000) throw error; }
  res.json({ message: 'Job saved.' });
});
router.delete('/saved/:jobId', async (req, res) => {
  await SavedJob.deleteOne({ user: req.user.id, jobId: req.params.jobId });
  res.json({ message: 'Job removed from your saved list.' });
});
router.get('/:jobId', async (req, res) => {
  let job = provider.get(req.params.jobId);
  if (!job && provider.mode() === 'adzuna' && req.params.jobId.startsWith('adzuna-')) job = (await SavedJob.find({ user: req.user.id }).lean()).find(item => item.jobId === req.params.jobId)?.snapshot;
  if (!job) return res.status(404).json({ message: 'Job not found. Search again to refresh live listings.' });
  res.json({ job });
});
module.exports = router;
