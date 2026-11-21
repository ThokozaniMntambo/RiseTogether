const mongoose = require('mongoose');
const schema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, jobId: { type: String, required: true }, title: String, employer: String, applicationUrl: String }, { timestamps: true });
schema.index({ user: 1, jobId: 1 }, { unique: true });
module.exports = mongoose.model('ExternalOpportunity', schema);
