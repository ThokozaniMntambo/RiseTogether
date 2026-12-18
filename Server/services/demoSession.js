const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const Workspace = require('../models/Workspace');
const SavedJob = require('../models/SavedJob');
const SavedResult = require('../models/SavedResult');
const samples = require('./demoData');
const Session = mongoose.model('DemoSession', new mongoose.Schema({
  token: { type: String, unique: true, required: true },
  expiresAt: { type: Date, expires: 0, required: true },
  used: { type: Number, default: 0 }, pending: String,
}, { timestamps: true }));
const Budget = mongoose.model('DemoBudget', new mongoose.Schema({
  _id: String, count: Number, micros: Number,
}));
const globalId = 'portfolio-v1';
const live = () => process.env.DEMO_LIVE_AI === 'true';
const transaction = callback => mongoose.connection.transaction(callback, { writeConcern: { w: 'majority' } });
async function prepare() {
  if (mongoose.connection.name !== 'risetogether_demo') throw new Error('Wrong demo database');
  await Promise.all([Session, Workspace, SavedJob, SavedResult, Budget].map(model => model.init()));
  await Budget.updateOne({ _id: globalId }, { $setOnInsert: { count: 0, micros: 0 } }, { upsert: true });
}
async function seed(token, old) {
  return transaction(async session => {
    if (old) {
      const previous = await Session.findOneAndDelete({ _id: old._id, expiresAt: { $gt: new Date() }, pending: null }, { session });
      if (!previous) return null;
      for (const model of [Workspace, SavedJob, SavedResult]) await model.deleteMany({ user: old._id }, { session });
      old = previous;
    }
    const [demo] = await Session.create([{ token, expiresAt: old?.expiresAt || new Date(Date.now() + 1800000), used: old?.used || 0 }], { session });
    const data = samples.fixtures(demo._id, demo.expiresAt);
    await Workspace.create([data.workspace], { session });
    await SavedJob.insertMany(data.saved, { session });
    await SavedResult.insertMany(data.results, { session });
    return demo;
  });
}
function user(demo) {
  return { id: demo.id, name: 'Naledi Mokoena', email: 'naledi@example.invalid', role: 'seeker', createdAt: demo.createdAt,
    demo: { expiresAt: demo.expiresAt, live: live(), remaining: 4 - demo.used, cv: samples.cv, conversation: samples.conversation } };
}
// Reserve both counters together. A failed or ambiguous commit never starts a provider call.
async function reserve(id) {
  const pending = randomUUID();
  const micros = Math.round(Number(process.env.AI_REQUEST_RESERVE_USD) * 1e6);
  const limit = Math.round(Number(process.env.AI_BUDGET_USD) * 1e6);
  if (!live() || !Number.isSafeInteger(micros) || micros < 100000 || !Number.isSafeInteger(limit)) return null;
  return transaction(async session => {
    const demo = await Session.findOneAndUpdate({ _id: id, expiresAt: { $gt: new Date() }, used: { $lt: 4 }, pending: null },
      { $inc: { used: 1 }, $set: { pending } }, { session, returnDocument: 'after' });
    if (!demo) return null;
    const result = await Budget.updateOne({ _id: globalId, count: { $lt: Number(process.env.AI_MAX_REQUESTS) }, micros: { $lte: limit - micros } },
      { $inc: { count: 1, micros } }, { session });
    if (!result.matchedCount) throw new Error('Demo allowance exhausted');
    return demo;
  });
}
module.exports = { Session, Budget, prepare, seed, user, live, reserve };
