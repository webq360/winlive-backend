import jwt, { SignOptions } from 'jsonwebtoken';
import { IJWTPayload } from '../types';

const JWT_SECRET = process.env.JWT_SECRET || 'winlive_super_secret_jwt_key_2024_development';
const JWT_EXPIRE = process.env.JWT_EXPIRE || '7d';
const REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'winlive_super_secret_refresh_key_2024';
const REFRESH_TOKEN_EXPIRE = process.env.REFRESH_TOKEN_EXPIRE || '30d';

/**
 * Generate Access Token
 */
export const generateAccessToken = (payload: IJWTPayload): string => {
  const options: SignOptions = {
    expiresIn: JWT_EXPIRE as any,
  };
  return jwt.sign(payload, JWT_SECRET, options);
};

/**
 * Generate Refresh Token
 */
export const generateRefreshToken = (payload: IJWTPayload): string => {
  const refreshPayload = { ...payload, type: 'refresh' };
  const options: SignOptions = {
    expiresIn: REFRESH_TOKEN_EXPIRE as any,
  };
  return jwt.sign(refreshPayload, REFRESH_TOKEN_SECRET, options);
};

/**
 * Generate Both Tokens
 */
export const generateTokens = (payload: IJWTPayload) => {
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
    return jwt.verify(token, JWT_SECRET) as IJWTPayload;
  } catch (error) {
    throw new Error('Invalid or expired token');
  }
};

/**
 * Verify Refresh Token
 */
export const verifyRefreshToken = (token: string): IJWTPayload => {
  try {
    return jwt.verify(token, REFRESH_TOKEN_SECRET) as IJWTPayload;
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
