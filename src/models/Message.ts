import mongoose, { Schema, Document } from 'mongoose';

export interface IMessage extends Document {
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  recipientId: string;
  recipientName: string;
  recipientAvatar?: string;
  type: 'text' | 'voice' | 'gift' | 'system_card' | 'reward_card';
  text?: string;
  metadata?: {
    giftName?: string;
    giftIcon?: string;
    coins?: string;
    duration?: string;
    title?: string;
    claimed?: boolean;
  };
  read: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const MessageSchema = new Schema<IMessage>(
  {
    conversationId: {
      type: String,
      required: true,
      index: true,
    },
    senderId: {
      type: String,
      required: true,
      index: true,
    },
    senderName: {
      type: String,
      required: true,
    },
    senderAvatar: {
      type: String,
      default: null,
    },
    recipientId: {
      type: String,
      required: true,
      index: true,
    },
    recipientName: {
      type: String,
      required: true,
    },
    recipientAvatar: {
      type: String,
      default: null,
    },
    type: {
      type: String,
      enum: ['text', 'voice', 'gift', 'system_card', 'reward_card'],
      default: 'text',
    },
    text: {
      type: String,
      default: '',
    },
    metadata: {
      giftName: { type: String },
      giftIcon: { type: String },
      coins: { type: String },
      duration: { type: String },
      title: { type: String },
      claimed: { type: Boolean, default: false },
    },
    read: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

export const Message = mongoose.model<IMessage>('Message', MessageSchema);

