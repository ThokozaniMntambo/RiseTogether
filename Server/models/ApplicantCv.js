const mongoose = require('mongoose');
const schema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }, name: { type: String, required: true, maxlength: 80 }, encrypted: { type: String, required: true, select: false } }, { timestamps: true });
module.exports = mongoose.model('ApplicantCv', schema);
