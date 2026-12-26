import mongoose, { Schema, Document } from 'mongoose';

export interface IParticipant {
  userId: string;
  name: string;
  avatar?: string;
  vip?: string;
  badge?: string;
  flag?: string;
  isOfficial?: boolean;
}

export interface IConversation extends Document {
  conversationId: string;
  type: 'direct' | 'system' | 'group';
  participants: string[]; // List of userIds or 'system'
  participantDetails: IParticipant[];
  lastMessage: string;
  lastMessageType: string;
  lastMessageTime: Date;
  unreadCounts: Record<string, number>;
  name?: string;
  avatar?: string;
  badge?: string;
  vip?: string;
  flag?: string;
  isOfficial?: boolean;
  mutedBy?: string[];
  clearedFor?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
  {
    conversationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['direct', 'system', 'group'],
      default: 'direct',
    },
    participants: {
      type: [String],
      required: true,
      index: true,
    },
    participantDetails: [
      {
        userId: { type: String, required: true },
        name: { type: String, required: true },
        avatar: { type: String, default: null },
        vip: { type: String, default: null },
        badge: { type: String, default: null },
        flag: { type: String, default: null },
        isOfficial: { type: Boolean, default: false },
      },
    ],
    lastMessage: {
      type: String,
      default: '',
    },
    lastMessageType: {
      type: String,
      default: 'text',
    },
    lastMessageTime: {
      type: Date,
      default: Date.now,
    },
    unreadCounts: {
      type: Map,
      of: Number,
      default: {},
    },
    name: {
      type: String,
      default: null,
    },
    avatar: {
      type: String,
      default: null,
    },
    badge: {
      type: String,
      default: null,
    },
    vip: {
      type: String,
      default: null,
    },
    flag: {
      type: String,
      default: null,
    },
    isOfficial: {
      type: Boolean,
      default: false,
    },
    mutedBy: {
      type: [String],
      default: [],
    },
    clearedFor: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

export const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);

