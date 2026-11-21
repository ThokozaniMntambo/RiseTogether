const router = require('express').Router();
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const d = require('../services/applicationData');
const Vacancy = require('../models/Vacancy'), Cv = require('../models/ApplicantCv'), Application = require('../models/Application'), External = require('../models/ExternalOpportunity');
const Workspace = require('../models/Workspace'), SavedJob = require('../models/SavedJob');
router.use((req, _res, next) => /^\/(opportunities|cvs|applications|recruitment)(\/|$)/.test(req.path) ? next() : next('router'));
router.use(require('../middleware/auth'));
router.use(rateLimit({ windowMs: 60000, limit: 90, keyGenerator: req => String(req.user.id), standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many application requests. Please wait a minute.' } }));
const run = fn => async (req, res, next) => { try { await fn(req, res); } catch (e) { if (e.applicationError) return res.status(e.status).json({ message: e.message }); if (e.code === 11000) return res.status(409).json({ message: 'This application or opportunity already exists. Check My Applications.' }); next(e); } };
const staff = (req, res, next) => d.staff(req.user) ? next() : res.status(403).json({ message: 'Verified employer or administrator access is required.' });
const validId = (req, res, next) => d.id(req.params.id) ? next() : res.status(404).json({ message: 'Record not found.' });
const summary = item => ({ _id: String(item._id), vacancy: String(item.vacancy), title: item.title, employer: item.employer, location: item.location, applicationType: item.applicationType || 'Internal', reference: item.reference, status: item.status, createdAt: item.createdAt });
router.get('/opportunities', run(async (_req, res) => { const vacancies = await Vacancy.find({ status: 'active', deadline: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(100).lean(); res.json({ vacancies: vacancies.map(d.publicVacancy) }); }));
router.get('/opportunities/:id', validId, run(async (req, res) => { const v = await Vacancy.findById(req.params.id).lean(); if (!v) throw d.fail(404, 'Vacancy not found.'); res.json({ vacancy: d.publicVacancy(v) }); }));
router.get('/recruitment/vacancies', staff, run(async (req, res) => { const vacancies = await Vacancy.find(d.owned(req.user)).sort({ createdAt: -1 }).limit(100).lean(); res.json({ vacancies: vacancies.map(d.publicVacancy) }); }));
router.post('/recruitment/vacancies', staff, run(async (req, res) => { const vacancy = await Vacancy.create({ ...d.vacancyInput(req.body, req.user), owner: req.user.id }); res.status(201).json({ vacancy: d.publicVacancy(vacancy) }); }));
router.put('/recruitment/vacancies/:id', staff, validId, run(async (req, res) => { const vacancy = await Vacancy.findOneAndUpdate({ _id: req.params.id, ...d.owned(req.user) }, { $set: d.vacancyInput(req.body, req.user), $inc: { revision: 1 } }, { new: true, runValidators: true }); if (!vacancy) throw d.fail(404, 'Vacancy not found.'); res.json({ vacancy: d.publicVacancy(vacancy) }); }));
router.get('/cvs', run(async (req, res) => { const cvs = await Cv.find({ user: req.user.id }).select('name createdAt').sort({ createdAt: -1 }).limit(100).lean(); res.json({ cvs: cvs.map(cv => ({ _id: String(cv._id), name: cv.name, createdAt: cv.createdAt })) }); }));
router.post('/cvs', run(async (req, res) => {
  if (!d.object(req.body, ['name', 'text']) || !d.text(req.body.name, 2, 80) || !d.text(req.body.text, 100, 32000) || Buffer.byteLength(req.body.text, 'utf8') > 65536) throw d.fail(422, 'Provide a CV name and 100–32,000 characters of plain text, at most 64 KiB.');
  const cv = await Cv.create({ user: req.user.id, name: req.body.name.trim(), encrypted: d.encrypt({ text: req.body.text.trim() }) });
  res.status(201).json({ cv: { _id: String(cv._id), name: cv.name, createdAt: cv.createdAt } });
}));
router.get('/cvs/:id', validId, run(async (req, res) => { const cv = await Cv.findOne({ _id: req.params.id, user: req.user.id }).select('+encrypted').lean(); if (!cv) throw d.fail(404, 'CV not found.'); res.json({ cv: { _id: String(cv._id), name: cv.name, text: d.decrypt(cv.encrypted).text } }); }));
router.delete('/cvs/:id', validId, run(async (req, res) => { const cv = await Cv.findOneAndDelete({ _id: req.params.id, user: req.user.id }); if (!cv) throw d.fail(404, 'CV not found.'); res.json({ message: 'Saved CV deleted. Submitted application snapshots remain unchanged.' }); }));
function applicationInput(data, submit = false) {
  if (!d.object(data, ['vacancyId', 'cvId', 'coverLetter', ...(submit ? ['reviewToken'] : [])])
      || !d.id(data.vacancyId)
      || (data.cvId !== undefined && data.cvId !== '' && !d.id(data.cvId))
      || (data.coverLetter !== undefined && !d.text(data.coverLetter, 0, 8000))
      || (submit && !d.text(data.reviewToken, 1, 2000))) {
    throw d.fail(422, 'Select a vacancy and review before submitting. Use a saved CV ID if attaching a CV and keep the optional cover letter within 8,000 characters.');
  }
}
async function snapshot(req, session = null) {
  const v = await Vacancy.findById(req.body.vacancyId).session(session).lean();
  if (!v || v.status !== 'active' || new Date(v.deadline) <= new Date()) throw d.fail(409, 'This vacancy is closed or its deadline has passed.');
  const cv = req.body.cvId ? await Cv.findOne({ _id: req.body.cvId, user: req.user.id }).select('+encrypted').session(session).lean() : null;
  if (req.body.cvId && !cv) throw d.fail(404, 'CV not found.');
  const workspace = await Workspace.findOne({ user: req.user.id }).session(session).lean();
  return {
    vacancy: { ...d.publicVacancy(v), revision: v.revision || 0 },
    applicant: { name: req.user.name, email: req.user.email, profile: workspace?.profile || {} },
    cv: cv ? { id: String(cv._id), name: cv.name, text: d.decrypt(cv.encrypted).text } : null,
    coverLetter: (req.body.coverLetter ?? '').trim(),
  };
}
router.post('/applications/preview', run(async (req, res) => { applicationInput(req.body); const details = await snapshot(req); res.json({ details, reviewToken: d.signReview(req.user, details) }); }));
router.post('/applications', run(async (req, res) => {
  applicationInput(req.body, true); d.key();
  const application = await mongoose.connection.transaction(async session => {
    const details = await snapshot(req, session); d.verifyReview(req.body.reviewToken, req.user, details);
    // Writing the vacancy in the transaction serializes submission against closure/editing.
    const v = await Vacancy.findOneAndUpdate({ _id: req.body.vacancyId, status: 'active', deadline: { $gt: new Date() }, revision: details.vacancy.revision }, { $inc: { submissionCount: 1 } }, { new: true, session });
    if (!v) throw d.fail(409, 'Vacancy changed. Review your application again.');
    const [created] = await Application.create([{ user: req.user.id, owner: v.owner, vacancy: v._id, title: v.title, employer: v.employer, location: v.location, applicationType: 'Internal', reference: `RT-${randomBytes(8).toString('hex').toUpperCase()}`, status: 'Submitted', encrypted: d.encrypt(details), history: [{ status: 'Submitted', at: new Date(), actor: req.user.id }] }], { session });
    return created;
  });
  res.status(201).json({ application: summary(application), message: 'Application received by RiseTogether for this hosted vacancy.' });
}));
router.get('/applications', run(async (req, res) => { const items = await Application.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(100).lean(); res.json({ applications: items.map(summary) }); }));
router.get('/recruitment/applications', staff, run(async (req, res) => { const items = await Application.find(d.owned(req.user)).sort({ createdAt: -1 }).limit(100).lean(); res.json({ applications: items.map(summary) }); }));
router.get('/applications/:id', validId, run(async (req, res) => {
  const filter = d.role(req.user) === 'admin' ? {} : { $or: [{ user: req.user.id }, ...(d.staff(req.user) ? [{ owner: req.user.id }] : [])] };
  const item = await Application.findOne({ _id: req.params.id, ...filter }).select('+encrypted').lean();
  if (!item) throw d.fail(404, 'Application not found.');
  res.json({ application: { ...summary(item), details: d.decrypt(item.encrypted), history: item.history.map(event => ({ status: event.status, at: event.at })) } });
}));
router.patch('/recruitment/applications/:id/status', staff, validId, run(async (req, res) => {
  if (!d.object(req.body, ['status']) || !d.statuses.includes(req.body.status)) throw d.fail(422, 'Choose a valid application status.');
  const item = await Application.findOneAndUpdate({ _id: req.params.id, ...d.owned(req.user), status: { $ne: req.body.status } }, { $set: { status: req.body.status }, $push: { history: { status: req.body.status, at: new Date(), actor: req.user.id } } }, { new: true, runValidators: true });
  if (!item) throw d.fail(409, 'Application not found or already has this status.');
  res.json({ application: summary(item) });
}));
router.post('/applications/external', run(async (req, res) => {
  if (!d.object(req.body, ['jobId']) || !d.text(req.body.jobId, 1, 120) || !req.body.jobId.startsWith('adzuna-')) throw d.fail(422, 'Choose a real Adzuna opportunity to track.');
  const job = require('../services/jobs').get(req.body.jobId) || (await SavedJob.findOne({ user: req.user.id, jobId: req.body.jobId }).lean())?.snapshot;
  if (!job || job.source !== 'adzuna' || !require('../services/adzuna').safeUrl(job.applicationUrl)) throw d.fail(404, 'Search again or save the vacancy before tracking.');
  const item = await External.findOneAndUpdate({ user: req.user.id, jobId: job.id }, { $setOnInsert: { user: req.user.id, jobId: job.id, title: job.title, employer: job.company, applicationUrl: job.applicationUrl } }, { upsert: true, new: true, runValidators: true });
  res.status(201).json({ opportunity: externalSummary(item) });
}));
function externalSummary(item) { return { _id: String(item._id), title: item.title, employer: item.employer, applicationUrl: require('../services/adzuna').safeUrl(item.applicationUrl), createdAt: item.createdAt, status: 'Tracking only — submission unverified' }; }
router.get('/applications/external/list', run(async (req, res) => { const items = await External.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(100).lean(); res.json({ opportunities: items.map(externalSummary) }); }));
module.exports = router;
