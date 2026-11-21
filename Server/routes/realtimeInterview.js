const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { randomUUID } = require('node:crypto');
const live = require('../services/realtimeInterview');
const { diagnose, localError, logFailure, logStart } = require('../services/realtimeDiagnostics');
const router = express.Router();
// Read-only local/database checks. Never opens a provider session or spends quota.
router.get('/configuration', async (req, res) => {
  const { inspect, durations } = require('../services/realtimeConfig');
  const result = inspect(String(req.user.id));
  const blockers = result.failures.map(error => ({ code: error.code, message: error.message }));
  try {
    const budget = await require('../services/aiUsage').budgetSnapshot(Math.ceil(Math.max(result.reserveUsd || 0, result.minimumVoiceReserveUsd) * 1e6) + Math.round(result.feedbackReserveUsd * 1e6), { voice: true });
    if (!budget.fitsVoiceAndFeedback) blockers.push({ code: 'VOICE_USAGE_LIMIT', message: budget.budgetPool === 'demo'
      ? 'The voice demonstration budget or shared request allowance cannot fund voice and feedback. Contact the administrator.'
      : 'The shared application budget or request allowance cannot fund voice and feedback. Contact the administrator.' });
  } catch { blockers.push({ code: 'VOICE_BUDGET_UNAVAILABLE', message: 'The application budget could not be verified. Live voice is blocked until this check succeeds.' }); }
  res.json({ configurationReady: blockers.length === 0, allowedDurations: durations.filter(seconds => seconds <= result.maxSeconds), blockers, verification: 'Local configuration and shared budget checks only; provider credentials, credits and live audio are not verified.', budgetEnforced: true });
});
// Mounted after the existing interview router's JWT and no-store middleware.
router.post('/sessions', (_req, res, next) => {
  const attemptId = res.locals.voiceAttemptId = randomUUID();
  res.set('X-Voice-Attempt-Id', attemptId);
  logStart(attemptId, 'request_received');
  res.once('finish', () => logStart(attemptId, 'response_sent', { status: res.statusCode }));
  res.once('close', () => {
    if (!res.writableFinished) logStart(attemptId, 'failure', { stage: 'response_delivery', code: 'VOICE_CLIENT_DISCONNECTED' });
  });
  next();
}, rateLimit({ windowMs: 60000, limit: 2, keyGenerator: req => String(req.user.id), standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => rejectStart(res, localError('VOICE_START_RATE_LIMIT', 429, 'Please wait a minute before starting another voice interview.'), 'rate_limit'),
}), async (req, res) => {
  const attemptId = res.locals.voiceAttemptId;
  const { setup, sdp, voice = 'marin', durationSeconds } = req.body || {};
  if (!setup || typeof setup.jobTitle !== 'string' || setup.jobTitle.trim().length < 2 || setup.jobTitle.length > 120
    || (setup.company !== undefined && (typeof setup.company !== 'string' || setup.company.length > 120))
    || !['General', 'Technical', 'Behavioural'].includes(setup.interviewType)
    || (durationSeconds !== undefined && ![300, 600].includes(durationSeconds))
    || !['marin', 'cedar'].includes(voice) || typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 24000) {
    return rejectStart(res, localError('VOICE_START_INVALID', 422, 'Provide valid interview details, voice and WebRTC offer.'), 'validation');
  }
  try {
    const result = await live.create(String(req.user.id), { jobTitle: setup.jobTitle.trim(), company: (setup.company || '').trim(), interviewType: setup.interviewType }, sdp, voice, { durationSeconds, attemptId });
    if (req.aborted || res.destroyed) { await live.stop(live.owned(result.id, String(req.user.id))); return; }
    res.json(result);
  } catch (e) { sendFailure(e, res); }
});
function rejectStart(res, error, stage) {
  logFailure(error, 'create', stage, res.locals.voiceAttemptId);
  return sendFailure(error, res);
}
function failure(e, res, _next, operation) {
  logFailure(e, operation, 'route');
  sendFailure(e, res);
}
function sendFailure(e, res) {
  if (res.destroyed || res.headersSent) return;
  const { status, retryAfter, ...body } = diagnose(e);
  if (retryAfter) res.set('Retry-After', String(retryAfter));
  res.status(status).json({ ...body, attemptId: res.locals.voiceAttemptId });
}
router.post('/sessions/:id/heartbeat', async (req, res, next) => {
  try { const s = live.owned(req.params.id, String(req.user.id)); await live.heartbeat(s); res.json({ ended: s.ended, reason: s.reason, failure: s.failure, oneMinuteWarning: Boolean(s.oneMinuteWarning), expiresAt: s.expiresAt }); }
  catch (e) { failure(e, res, next, 'heartbeat'); }
});
router.post('/sessions/:id/end', async (req, res, next) => {
  try { const s = live.owned(req.params.id, String(req.user.id)); await live.stop(s); res.json({ ended: true, reason: s.reason, cleanupPending: Boolean(s.cleanupPending) }); }
  catch (e) { failure(e, res, next, 'end'); }
});
router.post('/sessions/:id/feedback', async (req, res, next) => {
  try { res.json(await live.report(live.owned(req.params.id, String(req.user.id)))); }
  catch (e) { failure(e, res, next, 'feedback'); }
});
module.exports = router;
