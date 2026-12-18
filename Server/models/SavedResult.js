const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['career', 'cv', 'interview'], required: true },
  result: { type: mongoose.Schema.Types.Mixed, required: true },
}, { timestamps: true });
schema.index({ user: 1, createdAt: -1 });
if (process.env.PORTFOLIO_MODE === 'true') schema.add({ demoExpiry: { type: Date, required: true, expires: 0 } });
module.exports = mongoose.model('SavedResult', schema);
