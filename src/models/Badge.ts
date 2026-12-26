import mongoose, { Document, Schema } from 'mongoose';

export interface IBadge extends Document {
  name: string;
  icon: string;
  description: string;
  category: 'achievement' | 'honor' | 'activity' | 'special';
  levelType?: 'wealth' | 'charm';
  level: string;
  criterionType: 'level' | 'coin_balance' | 'bean_balance' | 'gift_count' | 'gift_receive_times' | 'gift_received_beans' | 'recharge_times' | 'login_count';
  order: number;
  status: 'active' | 'inactive';
  targetCount?: number;
  unlockedCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

const badgeSchema = new Schema<IBadge>(
  {
    name: {
      type: String,
      required: [true, 'Badge name is required'],
      trim: true,
      maxlength: [60, 'Badge name cannot exceed 60 characters'],
    },
    icon: {
      type: String,
      required: [true, 'Badge icon/image is required'],
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: [200, 'Description cannot exceed 200 characters'],
    },
    category: {
      type: String,
      enum: ['achievement', 'honor', 'activity', 'special'],
      default: 'achievement',
      index: true,
    },
    levelType: {
      type: String,
      enum: ['wealth', 'charm'],
      default: 'wealth',
      index: true,
    },
    level: {
      type: String,
      default: 'Lv.1',
      trim: true,
    },
    criterionType: {
      type: String,
      enum: ['level', 'coin_balance', 'bean_balance', 'gift_count', 'gift_receive_times', 'gift_received_beans', 'recharge_times', 'login_count'],
      default: 'level',
      index: true,
    },
    order: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    targetCount: {
      type: Number,
      default: 1,
    },
    unlockedCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast searching and sorting
badgeSchema.index({ category: 1, status: 1, order: 1 });
badgeSchema.index({ name: 'text', description: 'text' });

export const Badge = mongoose.model<IBadge>('Badge', badgeSchema);
export default Badge;

