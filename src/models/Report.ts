import mongoose, { Schema, Document } from 'mongoose';

export interface IReport extends Document {
  reporterId?: string;
  reporterName?: string;
  reportedUserId: string;
  targetUserId?: string;
  targetUserName?: string;
  reason: string;
  description?: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'dismissed';
  createdAt: Date;
  updatedAt: Date;
}

const reportSchema = new Schema<IReport>(
  {
    reporterId: { type: String, default: null, index: true },
    reporterName: { type: String, default: 'Anonymous' },
    reportedUserId: { type: String, required: true, index: true },
    targetUserId: { type: String, default: '' },
    targetUserName: { type: String, default: '' },
    reason: { type: String, required: true },
    description: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'reviewed', 'resolved', 'dismissed'],
      default: 'pending',
    },
  },
  {
    timestamps: true,
  }
);

export const Report = mongoose.model<IReport>('Report', reportSchema);
export default Report;

