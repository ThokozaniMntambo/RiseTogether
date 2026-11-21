const mongoose = require('mongoose');

const options = { versionKey: false };
const reservation = new mongoose.Schema({
  _id: String,
  userId: String,
  voiceMicros: Number,
  feedbackMicros: Number,
  requestCount: Number,
  budgetPool: String,
  createdAt: Date,
}, options);
const credit = new mongoose.Schema({
  _id: String, // One credit per reservation ID, enforced by MongoDB.
  amountMicros: Number,
  budgetPool: String,
  reason: String,
  upstreamStatus: Number,
  errorCode: String,
  requestId: String,
  createdAt: Date,
}, options);

module.exports = {
  VoiceReservation: mongoose.model('VoiceReservation', reservation),
  VoiceReservationCredit: mongoose.model('VoiceReservationCredit', credit),
};
