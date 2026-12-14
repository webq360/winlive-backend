import mongoose, { Schema } from 'mongoose';

const fields = {
  name: { type: String, required: true, trim: true, maxlength: 120 },
  provider: { type: String, required: true, trim: true, maxlength: 120 },
  type: { type: String, required: true, enum: ['VPS', 'Dedicated', 'Cloud', 'Shared', 'Serverless', 'Other'] },
  environment: { type: String, required: true, enum: ['Production', 'Staging', 'Development', 'Other'] },
  region: { type: String, trim: true, maxlength: 120 },
  endpoint: { type: String, trim: true, maxlength: 200 },
  status: { type: String, required: true, enum: ['Active', 'Inactive', 'Retired'] },
  cadence: { type: String, required: true, enum: ['Monthly', 'Quarterly', 'Annual', 'Usage-based', 'One-time'] },
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  cost: { type: Number, required: true, min: 0 },
  payment: { type: String, required: true, enum: ['Unpaid', 'Paid'] },
  renewalDate: { type: String, validate: (value: string) => {
    if (!value) return true;
    const date = new Date(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  } },
  notes: { type: String, trim: true, maxlength: 2000 },
};

export const ProviderService = mongoose.model('ProviderService', new Schema({
  ...fields,
  category: { type: String, required: true, index: true },
  type: { type: String, required: true, trim: true, maxlength: 120 },
  detail: { type: String, trim: true, maxlength: 200 },
}, { timestamps: true }));

export default mongoose.model('HostingService', new Schema(fields, { timestamps: true }));
