import mongoose, { Schema } from 'mongoose';

const nonnegative = { type: Number, required: true, min: 0, default: 0 };

const schema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120, unique: true },
  currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
  purchased: nonnegative,
  used: nonnegative,
  cost: nonnegative,
  paid: nonnegative,
  active: { type: Boolean, default: true },
  appliedPaymentInvoices: { type: [String], select: false },
}, { timestamps: true });

export default mongoose.model('AgoraAccount', schema);
