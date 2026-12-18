const mongoose = require('mongoose');
const step = new mongoose.Schema({ title: String, action: String, completed: { type: Boolean, default: false } }, { _id: false });
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  profile: {
    education: { type: String, default: '' }, interests: { type: String, default: '' },
    skills: { type: String, default: '' }, experience: { type: String, default: '' },
    goals: { type: String, default: '' }, constraints: { type: String, default: '' },
  },
  roadmap: { target: String, skills: [String], steps: [step], createdAt: Date },
}, { timestamps: true });
if (process.env.PORTFOLIO_MODE === 'true') schema.add({ demoExpiry: { type: Date, required: true, expires: 0 } });
module.exports = mongoose.model('Workspace', schema);
