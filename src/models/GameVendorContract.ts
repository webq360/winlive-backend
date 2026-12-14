import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  gameName: { type: String, required: true, trim: true, maxlength: 120 },
  provider: { type: String, required: true, trim: true, maxlength: 120 },
  licenseType: { type: String, required: true, enum: ['Subscription', 'Perpetual', 'Trial', 'Other'] },
  pricingModel: { type: String, required: true, enum: ['Fixed fee', 'Usage-based', 'Revenue share', 'Other'] },
  status: { type: String, required: true, enum: ['Active', 'Inactive'] },
  cost: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER },
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  cadence: { type: String, required: true, enum: ['Monthly', 'Quarterly', 'Annual', 'One-time', 'Other'] },
  payment: { type: String, required: true, enum: ['Unpaid', 'Paid'] },
  renewalDate: { type: String, validate: (value: string) => {
    if (!value) return true;
    const date = new Date(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  } },
  notes: { type: String, trim: true, maxlength: 2000 },
}, { timestamps: true });

schema.index({ gameName: 1, provider: 1 }, { unique: true });

export default mongoose.model('GameVendorContract', schema);
