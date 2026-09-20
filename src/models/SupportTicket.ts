import mongoose, { Schema, Document } from 'mongoose';

export interface ITicketMessage {
  sender: 'user' | 'agent' | 'admin';
  senderName: string;
  senderAvatar?: string;
  message: string;
  timestamp: Date;
  attachments?: string[];
}

export interface ISupportTicket extends Document {
  ticketNumber: string;
  userId?: mongoose.Types.ObjectId;
  userNumericId?: string;
  userName: string;
  userEmail: string;
  userAvatar?: string;
  subject: string;
  category: 'General' | 'Account' | 'Payment & Recharge' | 'Live Stream' | 'Gifts & Coins' | 'Bug Report' | 'Other';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  messages: ITicketMessage[];
  assignedTo?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ticketMessageSchema = new Schema<ITicketMessage>(
  {
    sender: { type: String, enum: ['user', 'agent', 'admin'], default: 'user' },
    senderName: { type: String, required: true },
    senderAvatar: { type: String, default: '' },
    message: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    attachments: { type: [String], default: [] },
  },
  { _id: false }
);

const supportTicketSchema = new Schema<ISupportTicket>(
  {
    ticketNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    userNumericId: {
      type: String,
      default: '',
    },
    userName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    userEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    userAvatar: {
      type: String,
      default: '',
    },
    subject: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ['General', 'Account', 'Payment & Recharge', 'Live Stream', 'Gifts & Coins', 'Bug Report', 'Other'],
      default: 'General',
      index: true,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
      index: true,
    },
    status: {
      type: String,
      enum: ['open', 'in_progress', 'resolved', 'closed'],
      default: 'open',
      index: true,
    },
    messages: {
      type: [ticketMessageSchema],
      default: [],
    },
    assignedTo: {
      type: String,
      default: 'Unassigned',
    },
  },
  {
    timestamps: true,
  }
);

export const SupportTicket = mongoose.model<ISupportTicket>('SupportTicket', supportTicketSchema);
