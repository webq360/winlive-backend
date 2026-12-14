import mongoose, { Schema } from 'mongoose';

export default mongoose.model('ScreenProof', new Schema({
  kind: { type: String, required: true, enum: ['voice-room', 'live-video'], index: true },
  roomId: { type: String, required: true },
  roomTitle: { type: String, required: true },
  hostName: String,
  uploader: { type: String, required: true },
  captureId: { type: String, required: true },
  publicId: { type: String, required: true, select: false },
  format: { type: String, required: true },
  bytes: { type: Number, required: true },
  durationSeconds: Number,
}, { timestamps: true }).index({ kind: 1, roomId: 1, uploader: 1, captureId: 1 }, { unique: true }));
