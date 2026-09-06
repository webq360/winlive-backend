import { Response } from 'express';

export interface ResponseData {
  success: boolean;
  message: string;
  data?: any;
  error?: any;
  statusCode: number;
}

/**
 * Send Success Response
 */
export const sendSuccess = (
  res: Response,
  statusCode: number,
  message: string,
  data?: any
): Response => {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
};

/**
 * Send Error Response
 */
export const sendError = (
  res: Response,
  statusCode: number,
  message: string,
  error?: any
): Response => {
  return res.status(statusCode).json({
    success: false,
    message,
    error,
  });
};

/**
 * Common Response Helpers
 */
export const responses = {
  // Success Responses
  created: (res: Response, message: string, data?: any) => 
    sendSuccess(res, 201, message, data),
  
  ok: (res: Response, message: string, data?: any) => 
    sendSuccess(res, 200, message, data),
  
  // Error Responses
  badRequest: (res: Response, message: string, error?: any) => 
    sendError(res, 400, message, error),
  
  unauthorized: (res: Response, message = 'Unauthorized') => 
    sendError(res, 401, message),
  
  forbidden: (res: Response, message = 'Forbidden') => 
    sendError(res, 403, message),
  
  notFound: (res: Response, message = 'Not Found') => 
    sendError(res, 404, message),
  
  conflict: (res: Response, message = 'Conflict') => 
    sendError(res, 409, message),
  
  serverError: (res: Response, message = 'Internal Server Error', error?: any) => 
    sendError(res, 500, message, error),
};
