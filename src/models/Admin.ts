import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface IAdminLoginHistory {
  ip: string;
  device: string;
  location: string;
  timestamp: Date;
  status: 'success' | 'failed';
}

export interface IAdminActivityLog {
  action: string;
  details: string;
  timestamp: Date;
  ip?: string;
}

export interface IAdminDocument extends Document {
  name: string;
  email: string;
  password: string;
  phone?: string;
  avatar?: string;
  bio?: string;
  role: 'superadmin' | 'admin' | 'moderator' | 'support' | string;
  roleTitle?: string;
  permissions: string[];
  status: 'active' | 'inactive' | 'suspended';
  lastLogin?: Date;
  lastLoginIp?: string;
  twoFactorEnabled?: boolean;
  loginHistory?: IAdminLoginHistory[];
  activityLogs?: IAdminActivityLog[];
  comparePassword(password: string): Promise<boolean>;
}

const adminSchema = new Schema<IAdminDocument>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/, 'Please provide a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    avatar: {
      type: String,
      default: '',
    },
    bio: {
      type: String,
      default: '',
    },
    role: {
      type: String,
      default: 'superadmin',
    },
    roleTitle: {
      type: String,
      default: 'Super Administrator',
    },
    permissions: {
      type: [String],
      default: ['all', 'users_manage', 'hosts_manage', 'finance_manage', 'settings_manage', 'moderation_manage'],
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'suspended'],
      default: 'active',
    },
    lastLogin: {
      type: Date,
      default: null,
    },
    lastLoginIp: {
      type: String,
      default: '127.0.0.1',
    },
    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },
    loginHistory: [
      {
        ip: { type: String, default: '127.0.0.1' },
        device: { type: String, default: 'Chrome / Windows 11' },
        location: { type: String, default: 'Dhaka, Bangladesh' },
        timestamp: { type: Date, default: Date.now },
        status: { type: String, default: 'success' },
      },
    ],
    activityLogs: [
      {
        action: { type: String, required: true },
        details: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now },
        ip: { type: String, default: '127.0.0.1' },
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Hash password before saving
adminSchema.pre<IAdminDocument>('save', async function (next) {
  if (!this.isModified('password')) {
    return next();
  }

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error as Error);
  }
});

// Method to compare passwords
adminSchema.methods.comparePassword = async function (password: string): Promise<boolean> {
  return await bcrypt.compare(password, this.password);
};

// Remove password from JSON response
adminSchema.methods.toJSON = function () {
  const admin = this.toObject();
  delete admin.password;
  return admin;
};

export const Admin = mongoose.model<IAdminDocument>('Admin', adminSchema);
