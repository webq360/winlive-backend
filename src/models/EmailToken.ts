import mongoose, { Schema, Document } from 'mongoose';

interface IEmailTokenDocument extends Document {
  email: string;
  token: string;
  type: 'verification' | 'password_reset';
  expiresAt: Date;
  createdAt: Date;
}

const emailTokenSchema = new Schema<IEmailTokenDocument>(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    token: {
      type: String,
      required: true,
      unique: true,
    },
    type: {
      type: String,
      enum: ['verification', 'password_reset'],
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
      index: { expireAfterSeconds: 0 }, // Auto delete after expiration
    },
  },
  {
    timestamps: true,
  }
);

export const EmailToken = mongoose.model<IEmailTokenDocument>('EmailToken', emailTokenSchema);
