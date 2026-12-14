import { Document } from 'mongoose';
import { Request } from 'express';

// User Types
export interface IUser extends Omit<Document, '_id'> {
  _id?: any;
  username: string;
  email: string;
  phone?: string;
  password: string;
  avatar?: string;
  level: number;
  coins: number;
  followers: number;
  vipStatus: 'none' | 'silver' | 'gold' | 'platinum' | 'diamond';
  status: 'active' | 'inactive' | 'suspended' | 'banned';
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  joinedDate: Date;
  lastActive?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

// Admin Types
export interface IAdmin extends Omit<Document, '_id'> {
  _id?: any;
  name: string;
  email: string;
  password: string;
  role: 'superadmin' | 'admin' | 'moderator';
  permissions: string[];
  status: 'active' | 'inactive';
  lastLogin?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

// Auth Response
export interface IAuthResponse {
  success: boolean;
  message: string;
  data?: {
    user?: IUser | IAdmin;
    tokens?: {
      accessToken: string;
      refreshToken: string;
    };
  };
  error?: string;
}

// JWT Payload
export interface IJWTPayload {
  id: string;
  email: string;
  role: 'user' | 'admin';
  type?: 'access' | 'refresh' | 'employee';
  sessionVersion?: string;
}

// Email Verification Token
export interface IEmailToken {
  email: string;
  token: string;
  expiresAt: Date;
}

// Request with User
export interface AuthenticatedRequest extends Request {
  user?: IJWTPayload;
}
