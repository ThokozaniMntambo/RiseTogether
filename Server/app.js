const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('./models/User');
const auth = require('./middleware/auth');

const app = express();
// Trust only the configured nearest proxy hop(s), never arbitrary forwarded chains.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));
app.use(helmet());
const allowedOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
app.use(cors({ origin: allowedOrigin, credentials: true }));
// Larger pasted CVs are allowed only on this endpoint; retain existing API limits.
app.use('/api/ai/cv-coach', express.json({ limit: '160kb' }));
// Five Unicode answers plus the signed, generated question set.
app.use('/api/ai/interview-coach', express.json({ limit: '96kb' }));
app.use('/api/workspace/results', express.json({ limit: '96kb' }));
// Bounded JSON text CV intake. Multipart extraction has its own authenticated route.
app.use(['/api/cvs', '/api/applications'], express.json({ limit: '192kb' }));
app.use('/api/recruitment/vacancies', express.json({ limit: '96kb' }));
app.use(express.json({ limit: '16kb' }));
app.use(cookieParser());
// Reject cross-origin browser mutations, including logout (CSRF protection).
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({ message: 'This origin is not allowed.' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') && req.get('origin') !== allowedOrigin) {
    return res.status(403).json({ message: 'This origin is not allowed.' });
  }
  next();
});
app.get('/api/health', (_req, res) => res.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));
// Render should route traffic only while the database is usable.
app.get('/api/ready', (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' });
});
const portfolio = process.env.PORTFOLIO_MODE === 'true';
app.get('/api/config', (_req, res) => res.json({ portfolio }));
// This router terminates unknown routes. Account APIs are never reachable in portfolio mode.
if (portfolio) app.use('/api', require('./routes/demo'));
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many attempts. Please try again in 15 minutes.' } });
const emailRule = body('email').isString().trim().isEmail().isLength({ max: 254 }).withMessage('Enter a valid email address.').toLowerCase();
function validate(req, res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) return res.status(422).json({ message: 'Please check your details.', errors: result.array().map(e => ({ field: e.path, message: e.msg })) });
  next();
}
function publicUser(user) { return { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt, role: require('./services/applicationData').role(user), employerName: user.employerName || '' }; }
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 7 * 24 * 60 * 60 * 1000 });
function session(res, user, status) {
  const token = jwt.sign({ v: user.sessionVersion ?? 0 }, process.env.JWT_SECRET, { subject: user.id, expiresIn: '7d', algorithm: 'HS256' });
  res.cookie('rt_session', token, cookieOptions()).status(status).json({ user: publicUser(user) });
}
app.post('/api/auth/register', limiter, [
  body('name').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Name must be between 2 and 80 characters.'),
  emailRule,
  body('password').isString().isLength({ min: 8 }).withMessage('Password must contain at least 8 characters.').custom(value => Buffer.byteLength(value, 'utf8') <= 72).withMessage('Password must be at most 72 UTF-8 bytes.'),

], validate, async (req, res, next) => {
  try {
    const { name, email, password } = req.body;
    const user = await User.create({ name, email, password: await bcrypt.hash(password, 12), role: 'seeker' });
    session(res, user, 201);
  } catch (error) { next(error); }
});
app.post('/api/auth/login', limiter, [emailRule, body('password').isString().notEmpty().isLength({ max: 256 }).withMessage('Enter your password.')], validate, async (req, res, next) => {
  try {
    const user = await User.findOne({ email: req.body.email }).select('+password');
    if (!user || !(await bcrypt.compare(req.body.password, user.password))) return res.status(401).json({ message: 'Email or password is incorrect.' });
    session(res, user, 200);
  } catch (error) { next(error); }
});
app.get('/api/ai/dev-test-mode', auth, (req, res) => res.json({ active: require('./services/devTestMode').active(req.user.id) }));
app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.post('/api/auth/logout', async (req, res, next) => {
  try {
    if (req.cookies.rt_session) {
      let payload;
      try { payload = jwt.verify(req.cookies.rt_session, process.env.JWT_SECRET, { algorithms: ['HS256'] }); } catch { /* Expired cookies can still be cleared. */ }
      if (payload && typeof payload.sub === 'string' && /^[a-f\d]{24}$/i.test(payload.sub)) {
        // Conditional increment makes replayed logout tokens harmless to newer sessions.
        const version = payload.v ?? 0;
        if (!Number.isSafeInteger(version) || version < 0) return res.status(401).json({ message: 'Invalid session.' });
        await User.updateOne({ _id: payload.sub, ...(version === 0 ? { $or: [{ sessionVersion: 0 }, { sessionVersion: { $exists: false } }] } : { sessionVersion: version }) }, { $inc: { sessionVersion: 1 } });
      }
    }
    const { maxAge, ...options } = cookieOptions();
    res.clearCookie('rt_session', options).json({ message: 'Signed out.' });
  } catch (error) { next(error); }
});
app.use(['/api/ai/career-coach', '/api/career-coach'], require('./routes/careerCoach'));
app.use('/api/ai/cv-coach', require('./routes/cvCoach'));
app.use('/api/ai/interview-coach', require('./routes/interviewCoach'));
app.use('/api/workspace', require('./routes/workspace'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/cv-upload', require('./routes/cvUpload'));
app.use('/api', require('./routes/applications'));
app.use('/api', (_req, res) => res.status(404).json({ message: 'Endpoint not found.' }));
app.use((error, _req, res, _next) => {
  if (error.code === 11000) return res.status(409).json({ message: 'An account with this email already exists.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON body.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large.' });
  console.error('Request failed:', error.name);
  res.status(503).json({ message: 'The service is temporarily unavailable. Please try again.' });
});
module.exports = app;
