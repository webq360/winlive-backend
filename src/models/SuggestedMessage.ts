import mongoose, { Document, Schema } from 'mongoose';

export interface ISuggestedMessage extends Document {
  text: string;
  textBn?: string;
  category: 'greeting' | 'compliment' | 'battle' | 'cheer' | 'general';
  target: 'all' | 'host' | 'viewer';
  status: 'active' | 'inactive';
  usageCount: number;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

const suggestedMessageSchema = new Schema<ISuggestedMessage>(
  {
    text: {
      type: String,
      required: true,
      trim: true,
    },
    textBn: {
      type: String,
      default: '',
      trim: true,
    },
    category: {
      type: String,
      enum: ['greeting', 'compliment', 'battle', 'cheer', 'general'],
      default: 'greeting',
      index: true,
    },
    target: {
      type: String,
      enum: ['all', 'host', 'viewer'],
      default: 'all',
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive'],
      default: 'active',
      index: true,
    },
    usageCount: {
      type: Number,
      default: 0,
    },
    order: {
      type: Number,
      default: 1,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const SuggestedMessage = mongoose.model<ISuggestedMessage>(
  'SuggestedMessage',
  suggestedMessageSchema
);
export default SuggestedMessage;

