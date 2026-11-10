import mongoose, { Schema, Document } from 'mongoose';

export type TaskTargetRole = 'all' | 'user' | 'host' | 'agency' | 'bd' | 'bdm';

export interface IDailyTask extends Document {
  taskKey: string;
  title: string;
  description: string;
  icon: string;
  targetValue: number;
  unit: string;
  rewardCoins: number;
  category: 'daily' | 'one_time';
  targetRole: TaskTargetRole;
  sortOrder: number;
  isActive: boolean;
  navigationAction?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICheckInConfig extends Document {
  dayRewards: number[]; // Array of 7 numbers for Days 1 to 7
  day7SpecialRewardTitle?: string;
  isActive: boolean;
  updatedAt: Date;
}

const DailyTaskSchema: Schema = new Schema(
  {
    taskKey: {
      type: String,
      required: [true, 'Task key is required'],
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    icon: {
      type: String,
      default: 'gift',
    },
    targetValue: {
      type: Number,
      required: true,
      default: 1,
    },
    unit: {
      type: String,
      default: 'times',
    },
    rewardCoins: {
      type: Number,
      required: true,
      default: 10,
    },
    category: {
      type: String,
      enum: ['daily', 'one_time'],
      default: 'daily',
    },
    targetRole: {
      type: String,
      enum: ['all', 'user', 'host', 'agency', 'bd', 'bdm'],
      default: 'all',
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    navigationAction: {
      type: String,
      default: 'explore_rooms',
    },
  },
  { timestamps: true }
);

const CheckInConfigSchema: Schema = new Schema(
  {
    dayRewards: {
      type: [Number],
      default: [10, 15, 20, 30, 50, 70, 100],
    },
    day7SpecialRewardTitle: {
      type: String,
      default: 'Day 7 Mystery Box',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const DailyTask = mongoose.model<IDailyTask>('DailyTask', DailyTaskSchema);
export const CheckInConfig = mongoose.model<ICheckInConfig>('CheckInConfig', CheckInConfigSchema);
