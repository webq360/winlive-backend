import mongoose, { Schema, Document } from 'mongoose';

export interface IMessage extends Document {
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  recipientId: string;
  recipientName: string;
  recipientAvatar?: string;
  type: 'text' | 'image' | 'voice' | 'gift' | 'system_card' | 'reward_card';
  text?: string;
  metadata?: {
    giftName?: string;
    giftIcon?: string;
    coins?: string | number;
    duration?: string;
    title?: string;
    claimed?: boolean;
    imageUrl?: string;
    audioUrl?: string;
    fileSize?: string;
    width?: number;
    height?: number;
  };
  read: boolean;
  status?: 'sent' | 'delivered' | 'read';
  hiddenFor?: string[];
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
      enum: ['text', 'image', 'voice', 'gift', 'system_card', 'reward_card'],
      default: 'text',
    },
    text: {
      type: String,
      default: '',
    },
    metadata: {
      giftName: { type: String },
      giftIcon: { type: String },
      coins: { type: Schema.Types.Mixed },
      duration: { type: String },
      title: { type: String },
      claimed: { type: Boolean, default: false },
      imageUrl: { type: String },
      audioUrl: { type: String },
      fileSize: { type: String },
      width: { type: Number },
      height: { type: Number },
    },
    read: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['sent', 'delivered', 'read'],
      default: 'sent',
    },
    // Per-user chat clearing keeps the other participant's history intact.
    hiddenFor: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

export const Message = mongoose.model<IMessage>('Message', MessageSchema);

