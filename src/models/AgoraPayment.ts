import mongoose, { Schema } from 'mongoose';

export default mongoose.model('AgoraPayment', new Schema({
  invoice: { type: String, required: true, unique: true },
  accountId: Schema.Types.ObjectId,
  accountName: { type: String, required: true },
  purchased: { type: Number, required: true },
  cost: { type: Number, required: true },
  transactionId: { type: String, unique: true, sparse: true },
  creditedAt: Date,
}, { timestamps: true }));
