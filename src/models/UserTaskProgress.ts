import mongoose, { Schema, Document } from 'mongoose';

export interface IUserTaskProgress extends Document {
  userId: mongoose.Types.ObjectId;
  dateString: string; // 'YYYY-MM-DD' in UTC or local
  checkInClaimed: boolean;
  streakCount: number; // Current streak (1-7)
  lastCheckInDate?: string; // 'YYYY-MM-DD'
  taskProgress: { [taskKey: string]: number };
  claimedTaskKeys: string[];
  createdAt: Date;
  updatedAt: Date;
}

const UserTaskProgressSchema: Schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    dateString: {
      type: String,
      required: true,
      index: true,
    },
    checkInClaimed: {
      type: Boolean,
      default: false,
    },
    streakCount: {
      type: Number,
      default: 0,
    },
    lastCheckInDate: {
      type: String,
    },
    taskProgress: {
      type: Map,
      of: Number,
      default: {},
    },
    claimedTaskKeys: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for instant single lookup per user per date
UserTaskProgressSchema.index({ userId: 1, dateString: 1 }, { unique: true });

export const UserTaskProgress = mongoose.model<IUserTaskProgress>(
  'UserTaskProgress',
  UserTaskProgressSchema
);

