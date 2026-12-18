const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  jobId: { type: String, required: true },
  snapshot: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });
schema.index({ user: 1, jobId: 1 }, { unique: true });
if (process.env.PORTFOLIO_MODE === 'true') schema.add({ demoExpiry: { type: Date, required: true, expires: 0 } });
module.exports = mongoose.model('SavedJob', schema);
