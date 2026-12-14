import mongoose, { Schema } from 'mongoose';

const amount = { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER };

export default mongoose.model('CloudinaryAccount', new Schema({
  cloudName: { type: String, required: true, trim: true, maxlength: 120, unique: true },
  plan: { type: String, required: true, trim: true, maxlength: 120 },
  environment: { type: String, required: true, enum: ['Production', 'Staging', 'Development', 'Other'] },
  status: { type: String, required: true, enum: ['Active', 'Inactive'] },
  creditsUsed: amount,
  creditLimit: amount,
  storageGb: amount,
  bandwidthGb: amount,
  transformations: { ...amount, validate: Number.isSafeInteger },
  cost: amount,
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  cadence: { type: String, required: true, enum: ['Monthly', 'Annual', 'Usage-based', 'Other'] },
  payment: { type: String, required: true, enum: ['Unpaid', 'Paid'] },
  renewalDate: { type: String, validate: (value: string) => {
    if (!value) return true;
    const date = new Date(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  } },
  notes: { type: String, trim: true, maxlength: 2000 },
}, { timestamps: true }));
