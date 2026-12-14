import mongoose, { Schema } from 'mongoose';

const thirdPartyBillSchema = new Schema(
  {
    category: { type: String, required: true, match: /^[a-z]+(?:-[a-z]+)*$/, maxlength: 60 },
    provider: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 160 },
    amount: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    dueDate: { type: String, required: true },
    frequency: {
      type: String,
      enum: ['one-time', 'monthly', 'quarterly', 'annual', 'usage-based'],
      required: true,
    },
    status: { type: String, enum: ['unpaid', 'paid', 'void'], required: true },
    reference: { type: String, trim: true, maxlength: 120 },
    notes: { type: String, trim: true, maxlength: 2000 },
  },
  { timestamps: true },
);

export default mongoose.model('ThirdPartyBill', thirdPartyBillSchema);
