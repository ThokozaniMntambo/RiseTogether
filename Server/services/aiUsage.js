const AiUsage = require('../models/AiUsage');
const { VoiceReservation, VoiceReservationCredit } = require('../models/VoiceReservation');
const { fields } = require('./realtimeDiagnostics');
const { AuthenticationError } = require('openai');

const globalBudgetId = 'career-coach:global-budget:v1';
function budgetFields(demo) {
  const reserved = demo ? 'demoReservedMicros' : 'reservedMicros';
  const credited = demo ? 'demoCreditedMicros' : 'creditedMicros';
  const net = { $subtract: [{ $ifNull: [`$${reserved}`, 0] }, { $ifNull: [`$${credited}`, 0] }] };
  return { reserved, credited, net };
}

function integer(name, fallback) {
  const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
  if (!Number.isSafeInteger(value) || value < 1 || value > 10000) throw new Error(`Invalid ${name}`);
  return value;
}
function money(name, fallback) {
  const value = process.env[name] === undefined ? fallback : process.env[name];
  return parseMoney(value, name);
}
function parseMoney(value, name) {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,6})?$/.test(value)) throw new Error(`Invalid ${name}`);
  const micros = Math.round(Number(value) * 1000000);
  if (!Number.isSafeInteger(micros) || micros < 1) throw new Error(`Invalid ${name}`);
  return micros;
}
function demoBudgetMicros() {
  return process.env.REALTIME_DEMO_BUDGET_USD === undefined ? 0 : money('REALTIME_DEMO_BUDGET_USD');
}
const authorizedDemoCeiling = baseline => ({ $ifNull: ['$demoAuthorizedMicros', baseline] });

class DemoAuthorizationError extends Error {}

async function authorizeDemoBudget({ expectedUsd, totalUsd, reason }) {
  let baseline, previousMicros, authorizedMicros;
  try {
    baseline = demoBudgetMicros();
    previousMicros = parseMoney(expectedUsd, 'expected total');
    authorizedMicros = parseMoney(totalUsd, 'new total');
  } catch (error) { throw new DemoAuthorizationError(error.message); }
  if (!baseline) throw new DemoAuthorizationError('Enable an administrator-approved REALTIME_DEMO_BUDGET_USD first');
  if (authorizedMicros <= previousMicros) throw new DemoAuthorizationError('The new total must exceed the current total');
  const note = typeof reason === 'string' ? reason.trim() : '';
  if (note.length < 3 || note.length > 160 || /[\r\n]/.test(note)) throw new DemoAuthorizationError('Provide a one-line approval reason (3–160 characters)');

  await initialise(globalBudgetId);
  const authorization = { previousMicros, authorizedMicros, reason: note, authorizedAt: new Date() };
  const result = await AiUsage.updateOne(
    { _id: globalBudgetId, $expr: { $eq: [authorizedDemoCeiling(baseline), previousMicros] } },
    { $set: { demoAuthorizedMicros: authorizedMicros }, $push: { demoAuthorizations: authorization } },
    { writeConcern: { w: 'majority' } },
  );
  if (result.matchedCount !== 1) throw new DemoAuthorizationError('Demo ceiling changed. Review the latest diagnostics before authorizing again');
  return { previousUsd: previousMicros / 1e6, authorizedUsd: authorizedMicros / 1e6, authorizedAt: authorization.authorizedAt };
}
async function initialise(id, expiresAt, session) {
  try {
    await AiUsage.updateOne({ _id: id }, { $setOnInsert: { count: 0, reservedMicros: 0, ...(expiresAt ? { expiresAt } : {}) } }, { upsert: true, session });
  } catch (error) {
    // Concurrent first requests can race to insert the same unique _id.
    if (session || error.code !== 11000) throw error;
  }
}

async function reserve(userId, now = Date.now(), model = process.env.OPENAI_MODEL?.trim() || 'gpt-5.6-terra', audioReserveMicros, requestCount = 1, { enforceLimits = false, session, demoMicros = 0 } = {}) {
  if (!/^[a-f\d]{24}$/i.test(userId)) throw new Error('Invalid quota user');
  if (![1, 2].includes(requestCount)) throw new Error('Invalid request count');
  // Audio bundles and voice feedback always enforce normal quotas, including local test accounts.
  const relaxed = audioReserveMicros === undefined && !enforceLimits && require('./devTestMode').active(userId);
  const hourly = integer('AI_USER_HOURLY_LIMIT', 3);
  const daily = integer('AI_USER_DAILY_LIMIT', 5);
  const maxRequests = integer('AI_MAX_REQUESTS', 20);
  const budget = demoMicros || money('AI_BUDGET_USD', '3.00');
  const { reserved, net } = budgetFields(Boolean(demoMicros));
  // Unknown model pricing must be reviewed explicitly instead of inheriting a cheap-model estimate.
  const reviewedModel = ['gpt-5.6-terra', 'gpt-4.1-mini'].includes(model);
  if (!reviewedModel && audioReserveMicros === undefined && process.env.AI_REQUEST_RESERVE_USD === undefined) throw new Error('Configure AI_REQUEST_RESERVE_USD for the selected model');
  if (audioReserveMicros !== undefined && (!Number.isSafeInteger(audioReserveMicros) || audioReserveMicros < 1000000)) throw new Error('Invalid audio reservation');
  const reserveMicros = audioReserveMicros ?? money('AI_REQUEST_RESERVE_USD', '0.10');
  if (reviewedModel && reserveMicros < 100000) throw new Error('Default model reservation must be at least $0.10');

  for (const [period, duration, limit] of [['hour', 3600000, hourly], ['day', 86400000, daily]]) {
    const bucket = Math.floor(now / duration);
    const end = (bucket + 1) * duration;
    // Keep historical IDs: these buckets and the global budget serve ALL AI coaches.
    const id = `career-coach:${userId}:${period}:${bucket}`;
    await initialise(id, new Date(end + 86400000), session);
    const usage = await AiUsage.findOneAndUpdate({ _id: id, ...(!relaxed ? { count: { $lt: limit - requestCount + 1 } } : {}) }, { $inc: { count: requestCount } }, { new: true, session });
    if (!usage) return { allowed: false, retryAfter: Math.ceil((end - now) / 1000), message: `Your ${period === 'hour' ? 'hourly' : 'daily'} AI usage limit has been reached. Please try again later.` };
  }

  await initialise(globalBudgetId, undefined, session);
  // A single atomic write enforces both global caps across processes and restarts.
  const balanceLimit = demoMicros ? { $subtract: [authorizedDemoCeiling(budget), reserveMicros] } : budget - reserveMicros;
  const usage = await AiUsage.findOneAndUpdate({ _id: globalBudgetId, ...(!relaxed ? { count: { $lt: maxRequests - requestCount + 1 }, $expr: { $lte: [net, balanceLimit] } } : {}) }, { $inc: { count: requestCount, [reserved]: reserveMicros } }, { new: true, session });
  if (!usage) return { allowed: false, message: demoMicros
    ? 'The voice demonstration budget or shared request allowance is exhausted. Please contact the administrator.'
    : 'AI coaching has reached its shared usage budget. Please contact the administrator.' };
  return { allowed: true };
}

async function reserveVoice(attemptId, userId, model, voiceMicros, feedbackMicros) {
  const now = Date.now();
  const demoMicros = demoBudgetMicros();
  const budgetPool = demoMicros ? 'demo' : 'shared';
  return AiUsage.db.transaction(async session => {
    const result = await reserve(userId, now, model, voiceMicros + feedbackMicros, 2, { enforceLimits: true, session, demoMicros });
    if (result.allowed) {
      await VoiceReservation.create([{ _id: attemptId, userId, voiceMicros, feedbackMicros, budgetPool, requestCount: 2, createdAt: new Date(now) }], { session });
    }
    return result;
  }, { writeConcern: { w: 'majority' } });
}

async function creditRejectedVoice(attemptId, error) {
  // Only the initial SDK create call may supply this authentication response.
  if (!(error instanceof AuthenticationError) || error.status !== 401) return false;
  const { upstreamStatus, errorCode, requestId } = fields(error);
  const createdAt = new Date();
  try {
    return await AiUsage.db.transaction(async session => {
      const reservation = await VoiceReservation.findById(attemptId).session(session).lean();
      if (!reservation || await VoiceReservationCredit.findById(attemptId).session(session).lean()) return false;
      const amountMicros = reservation.voiceMicros + reservation.feedbackMicros;
      const budgetPool = reservation.budgetPool || 'shared';
      const { credited, net } = budgetFields(budgetPool === 'demo');
      await VoiceReservationCredit.create([{
        _id: attemptId, amountMicros, budgetPool, reason: 'provider_create_authentication_rejected',
        upstreamStatus, errorCode, requestId, createdAt,
      }], { session });
      const result = await AiUsage.updateOne(
        { _id: globalBudgetId, $expr: { $gte: [net, amountMicros] } },
        { $inc: { [credited]: amountMicros } },
        { session },
      );
      if (result.matchedCount !== 1) throw new Error('Voice credit could not be applied to the shared budget');
      return true;
    }, { writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code === 11000 && await VoiceReservationCredit.exists({ _id: attemptId })) return false;
    throw error;
  }
}

async function budgetSnapshot(requiredMicros = 0, { voice = false } = {}) {
  const demoMicros = voice ? demoBudgetMicros() : 0;
  const fields = budgetFields(Boolean(demoMicros));
  const maximumRequests = integer('AI_MAX_REQUESTS', 20);
  const record = await AiUsage.findById(globalBudgetId).lean();
  const ceilingMicros = demoMicros ? record?.demoAuthorizedMicros ?? demoMicros : money('AI_BUDGET_USD', '3.00');
  const reservedMicros = record?.[fields.reserved] || 0;
  const creditedMicros = record?.[fields.credited] || 0;
  const remainingMicros = ceilingMicros - reservedMicros + creditedMicros;
  const count = record?.count || 0;
  const remainingRequestSlots = Math.max(0, maximumRequests - count);
  const fundableVoiceSessions = requiredMicros > 0 ? Math.floor(Math.max(0, remainingMicros) / requiredMicros) : null;
  return { budgetPool: demoMicros ? 'demo' : 'shared', ceilingUsd: ceilingMicros / 1e6, reservedUsd: reservedMicros / 1e6, creditedUsd: creditedMicros / 1e6,
    ...(demoMicros ? { ceilingSource: record?.demoAuthorizedMicros == null ? 'environment_baseline' : 'administrator_approval' } : {}),
    remainingReservationUsd: Math.max(0, remainingMicros) / 1e6,
    reservedRequestSlots: count, remainingRequestSlots,
    fundableVoiceSessions,
    additionalVoiceSessions: fundableVoiceSessions === null ? null : Math.min(fundableVoiceSessions, Math.floor(remainingRequestSlots / 2)),
    fitsVoiceAndFeedback: remainingMicros >= requiredMicros && maximumRequests - count >= 2,
    providerCreditBalanceVerified: false };
}
module.exports = { reserve, reserveVoice, creditRejectedVoice, budgetSnapshot, demoBudgetMicros, authorizeDemoBudget, DemoAuthorizationError };
