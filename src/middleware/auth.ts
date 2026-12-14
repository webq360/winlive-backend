import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt';
import { Employee } from '../models/Employee';
import { responses } from '../utils/response';
import { AuthenticatedRequest } from '../types';

/**
 * Auth Middleware - Verify JWT Token
 */
export const authMiddleware = (
  req: Request | AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const token = (req as any).headers.authorization?.split(' ')[1];

    if (!token) {
      responses.unauthorized(res, 'No token provided');
      return;
    }

    const decoded = verifyAccessToken(token);
    (req as any).user = decoded;
    next();
  } catch (error) {
    responses.unauthorized(res, 'Invalid or expired token');
  }
};

/**
 * Admin Only Middleware (Permits admin and superadmin)
 */
export const adminOnly = (
  req: Request | AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const role = (req as any).user?.role;
    if (!role || (role !== 'admin' && role !== 'superadmin')) {
      responses.forbidden(res, 'Admin access required');
      return;
    }
    next();
  } catch (error) {
    responses.serverError(res, 'Authorization error');
  }
};

/**
 * User Only Middleware
 */
export const userOnly = (
  req: Request | AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    if (!(req as any).user || (req as any).user.role !== 'user') {
      responses.forbidden(res, 'User access required');
      return;
    }
    next();
  } catch (error) {
    responses.serverError(res, 'Authorization error');
  }
};

/**
 * Optional Auth Middleware
 */
export const optionalAuth = (
  req: Request | AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const token = (req as any).headers.authorization?.split(' ')[1];
    if (token) {
      const decoded = verifyAccessToken(token);
      (req as any).user = decoded;
    }
    next();
  } catch (error) {
    // Token invalid, but that's okay for optional auth
    next();
  }
};

/** Verify the current employee grant for a delegated management action. */
export const adminOrEmployeePermission = (moduleKey: string, ...actions: string[]) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const identity = (req as AuthenticatedRequest).user;
    if (identity?.type !== 'employee') {
      return adminOnly(req, res, next);
    }

    try {
      const employee = await Employee.findOne({ _id: identity.id, deletedAt: null, isActive: true })
        .select('permissions sessionVersion').lean();
      if (!employee || employee.sessionVersion !== identity.sessionVersion) {
        return responses.unauthorized(res, 'Employee session is unavailable');
      }
      if (!employee.permissions.includes(moduleKey) && !actions.some((action) => employee.permissions.includes(`${moduleKey}:${action}`))) {
        return responses.forbidden(res, 'This action is not assigned to your account');
      }
      if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body &&
        Object.keys(req.body).some((key) => key.startsWith('$') || key.includes('.'))) {
        return responses.badRequest(res, 'Invalid update fields');
      }
      res.locals.employeePermissions = employee.permissions;
      next();
    } catch {
      return responses.serverError(res, 'Authorization error');
    }
  };
