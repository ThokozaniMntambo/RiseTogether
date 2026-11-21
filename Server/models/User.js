const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  sessionVersion: { type: Number, default: 0, select: true },
  // Only an operator may provision these fields after verifying an employer.
  role: { type: String, enum: ['seeker', 'employer', 'admin'], default: 'seeker' },
  employerName: { type: String, maxlength: 120, default: '' },
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
