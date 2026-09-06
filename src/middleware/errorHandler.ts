import { Response, NextFunction } from 'express';
import { responses } from '../utils/response';

export interface AppError extends Error {
  statusCode?: number;
  isOperational?: boolean;
}

/**
 * Error Handler Middleware
 */
export const errorHandler = (
  err: AppError,
  _req: any,
  res: Response,
  _next: NextFunction
): void => {
  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal Server Error';

  console.error('Error:', {
    statusCode,
    message,
    stack: err.stack,
  });

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    responses.badRequest(res, 'Validation Error', err);
    return;
  }

  // Mongoose duplicate key error
  if ((err as any).code === 11000) {
    const field = Object.keys((err as any).keyPattern)[0];
    responses.conflict(res, `${field} already exists`);
    return;
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    responses.unauthorized(res, 'Invalid token');
    return;
  }

  if (err.name === 'TokenExpiredError') {
    responses.unauthorized(res, 'Token expired');
    return;
  }

  // Generic error
  if (statusCode >= 500) {
    responses.serverError(res, message);
  } else {
    responses.badRequest(res, message);
  }
};

/**
 * 404 Handler
 */
export const notFoundHandler = (
  req: any,
  res: Response,
  _next: NextFunction
): void => {
  responses.notFound(res, `Route ${req.originalUrl} not found`);
};

/**
 * Async Error Wrapper
 */
export const asyncHandler = (
  fn: (req: any, res: Response, next: NextFunction) => Promise<any>
) => {
  return (req: any, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
