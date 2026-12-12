import mongoose, { Schema } from 'mongoose';

const RoomPaymentSchema = new Schema({
  _id: { type: String, required: true },
  fingerprint: { type: String, required: true },
  result: { type: Schema.Types.Mixed },
}, { timestamps: true });

export const RoomPayment = mongoose.model('RoomPayment', RoomPaymentSchema);
