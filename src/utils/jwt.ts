import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { IJWTPayload } from '../types';

type TokenPayload = IJWTPayload | {
  id: string;
  email: string;
  role: string;
  type: 'employee';
  sessionVersion?: string;
};

const DEV_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
const DEV_EPHEMERAL_REFRESH = crypto.randomBytes(32).toString('hex');

const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable is required in production');
  }
  return DEV_EPHEMERAL_SECRET;
};

const getRefreshSecret = (): string => {
  const secret = process.env.REFRESH_TOKEN_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('REFRESH_TOKEN_SECRET environment variable is required in production');
  }
  return DEV_EPHEMERAL_REFRESH;
};

// A room grant is signed with a distinct key and cannot authenticate an API request.
const roomGrantKey = () => crypto.createHmac('sha256', getJwtSecret()).update('room-access').digest();

export const signRoomGrant = (userId: string, roomId: string, lock: string): string =>
  jwt.sign({ lock }, roomGrantKey(), { subject: userId, audience: roomId, expiresIn: '12h' });

export const verifyRoomGrant = (
  token: unknown, userId: string, roomId: string, lock: string
): boolean => {
  if (typeof token !== 'string' || !token) return false;
  try {
    const payload = jwt.verify(token, roomGrantKey(), { subject: userId, audience: roomId });
    return typeof payload !== 'string' && payload.lock === lock;
  } catch {
    return false;
  }
};

/**
 * Generate Access Token
 */
export const generateAccessToken = (payload: TokenPayload): string => {
  const options: SignOptions = {
    expiresIn: (payload.type === 'employee' || ['admin', 'superadmin', 'moderator'].includes(payload.role)
      ? '24h' : (process.env.JWT_EXPIRE || '7d')) as any,
  };
  return jwt.sign(payload, getJwtSecret(), options);
};

/**
 * Generate Refresh Token
 */
export const generateRefreshToken = (payload: TokenPayload): string => {
  const refreshPayload = { ...payload, type: 'refresh' };
  const options: SignOptions = {
    expiresIn: (payload.type === 'employee' || ['admin', 'superadmin', 'moderator'].includes(payload.role)
      ? '24h' : (process.env.REFRESH_TOKEN_EXPIRE || '30d')) as any,
  };
  return jwt.sign(refreshPayload, getRefreshSecret(), options);
};

/**
 * Generate Both Tokens
 */
export const generateTokens = (payload: TokenPayload) => {
  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
  };
};

/**
 * Verify Access Token
 */
export const verifyAccessToken = (token: string): IJWTPayload => {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as IJWTPayload & jwt.JwtPayload;
    if (payload.type === 'employee' || ['admin', 'superadmin', 'moderator'].includes(payload.role)) {
      // Also cap previously issued, longer-lived portal tokens. Activity cannot renew this deadline.
      if (!payload.iat || Date.now() >= (payload.iat + 86400) * 1000) throw new Error('Portal session expired');
    }
    return payload;
  } catch (error) {
    throw new Error('Invalid or expired token');
  }
};

/**
 * Verify Refresh Token
 */
export const verifyRefreshToken = (token: string): IJWTPayload => {
  try {
    return jwt.verify(token, getRefreshSecret()) as IJWTPayload;
  } catch (error) {
    throw new Error('Invalid or expired refresh token');
  }
};

/**
 * Decode Token (without verification)
 */
export const decodeToken = (token: string): any => {
  return jwt.decode(token);
};
