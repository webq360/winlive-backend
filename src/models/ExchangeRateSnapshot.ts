import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  _id: { type: String },
  rates: { type: Schema.Types.Mixed, default: {} },
  rateDate: { type: String, default: '' },
  currencyCount: { type: Number, default: 0 },
  countryCount: { type: Number, default: 0 },
  checkedAt: Date,
  syncedAt: Date,
  lastAttemptAt: Date,
  nextCheckAt: { type: Date, default: () => new Date(0) },
  lockedUntil: { type: Date, default: () => new Date(0) },
  lastError: { type: String, default: '' },
});

export const ExchangeRateSnapshot = mongoose.model('ExchangeRateSnapshot', schema);
