const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, vacancy: { type: mongoose.Schema.Types.ObjectId, ref: 'Vacancy', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  reference: { type: String, required: true, unique: true }, title: String, employer: String,
  location: String,
  applicationType: { type: String, enum: ['Internal'], default: 'Internal' },
  status: { type: String, enum: require('../services/applicationData').statuses, default: 'Submitted' },
  encrypted: { type: String, required: true, select: false },
  history: [{ status: String, at: Date, actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }],
}, { timestamps: true });
schema.index({ user: 1, vacancy: 1 }, { unique: true });
schema.index({ user: 1, createdAt: -1 });
module.exports = mongoose.model('Application', schema);
