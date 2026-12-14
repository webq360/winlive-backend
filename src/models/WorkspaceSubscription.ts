import mongoose, { Schema } from 'mongoose';

const seats = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

const schema = new Schema({
  domain: { type: String, required: true, trim: true, lowercase: true, maxlength: 253,
    match: /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/ },
  plan: { type: String, required: true, trim: true, maxlength: 120 },
  provider: { type: String, required: true, trim: true, maxlength: 120 },
  status: { type: String, required: true, enum: ['Active', 'Inactive'] },
  purchasedSeats: seats,
  assignedSeats: seats,
  cost: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER },
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  cadence: { type: String, required: true, enum: ['Monthly', 'Annual', 'Other'] },
  payment: { type: String, required: true, enum: ['Unpaid', 'Paid'] },
  renewalDate: { type: String, validate: (value: string) => {
    if (!value) return true;
    const date = new Date(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  } },
  notes: { type: String, trim: true, maxlength: 2000 },
}, { timestamps: true });

schema.index({ domain: 1, plan: 1 }, { unique: true });

export default mongoose.model('WorkspaceSubscription', schema);
