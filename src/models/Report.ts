import mongoose, { Schema, Document } from 'mongoose';

export interface IReport extends Document {
  reportType: 'user' | 'room' | 'message' | 'agency' | 'game';
  reportedId: string;
  reportedName: string;
  reportedAvatar?: string;
  reportedContent?: string; // For message reports or room title
  reporterId?: string;
  reporterName?: string;
  reason: string;
  description?: string;
  evidence?: string[];
  actionTaken?: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'dismissed';
  createdAt: Date;
  updatedAt: Date;
}

const reportSchema = new Schema<IReport>(
  {
    reportType: {
      type: String,
      enum: ['user', 'room', 'message', 'agency', 'game'],
      required: true,
      default: 'user',
      index: true,
    },
    reportedId: {
      type: String,
      required: true,
      index: true,
    },
    reportedName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    reportedAvatar: {
      type: String,
      default: '',
    },
    reportedContent: {
      type: String,
      default: '',
    },
    reporterId: {
      type: String,
      default: null,
      index: true,
    },
    reporterName: {
      type: String,
      default: 'Anonymous',
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    evidence: {
      type: [String],
      default: [],
    },
    actionTaken: {
      type: String,
      default: 'None',
    },
    status: {
      type: String,
      enum: ['pending', 'reviewed', 'resolved', 'dismissed'],
      default: 'pending',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const Report = mongoose.model<IReport>('Report', reportSchema);
export default Report;
