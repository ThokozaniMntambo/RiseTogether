const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, maxlength: 120 }, employer: { type: String, required: true, maxlength: 120 }, location: { type: String, required: true, maxlength: 150 },
  description: { type: String, required: true, maxlength: 12000 }, requirements: { type: String, required: true, maxlength: 6000 },
  employmentType: { type: String, required: true, enum: require('../services/applicationData').types },
  demoSeedKey: String,
  experienceLevel: String,
  responsibilities: { type: [String], default: undefined },
  skills: { type: [String], default: undefined },
  deadline: { type: Date, required: true }, status: { type: String, enum: ['active', 'closed'], default: 'active' },
  submissionCount: { type: Number, default: 0 }, revision: { type: Number, default: 0 },
}, { timestamps: true });
schema.index({ status: 1, deadline: 1, createdAt: -1 });
module.exports = mongoose.model('Vacancy', schema);
