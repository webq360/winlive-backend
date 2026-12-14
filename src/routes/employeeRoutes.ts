import express, { type RequestHandler } from 'express';
import { Employee } from '../models/Employee';
import type { AuthenticatedRequest } from '../types';
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';
import {
  createEmployee,
  getEmployeesByRole,
  getEmployeeById,
  getEmployeeSession,
  updateOwnEmployeeProfile,
  getEmployeeModule,
  updateEmployee,
  toggleEmployeeStatus,
  generateLoginLink,
  verifyLoginToken,
  deleteEmployee,
  oneClickLogin,
  employeeLogin,
} from '../controllers/employeeController';

const router = express.Router();

// Public employee login & token verification
router.post('/login', employeeLogin);
router.post('/verify-login-token', verifyLoginToken);
router.get('/me', authMiddleware as any, getEmployeeSession);
router.put('/me/profile', authMiddleware, updateOwnEmployeeProfile);
router.get('/me/modules/:moduleKey', authMiddleware as any, getEmployeeModule);

// Management routes (strictly require verified admin/superadmin JWT)
router.get('/', authMiddleware as any, adminOnly as any, getEmployeesByRole);
router.post('/', authMiddleware as any, adminOnly as any, createEmployee);
router.get('/:id', authMiddleware as any, adminOnly as any, getEmployeeById);
router.put('/:id', authMiddleware as any, adminOnly as any, updateEmployee);
router.patch('/:id/toggle-status', authMiddleware as any, adminOnly as any, toggleEmployeeStatus);
router.post('/:id/generate-login-link', authMiddleware as any, adminOnly as any, generateLoginLink);
router.post('/:id/one-click-login', authMiddleware as any, adminOnly as any, oneClickLogin);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteEmployee);

const employeeManagementModules = {
  gm: 'GM',
  agm: 'AGM',
  rjCoDirector: 'RJ_CO_DIRECTOR',
  officialAdmin: 'OFFICIAL_ADMIN',
} as const;

const constrainTarget = (role: string): RequestHandler => async (req, res, next) => {
  try {
    const actor = (req as AuthenticatedRequest).user;
    const target = await Employee.findOne({ _id: req.params.id, role, deletedAt: null })
      .select('permissions').lean();
    if (!target) {
      res.status(404).json({ success: false, message: 'Employee not found' });
      return;
    }
    const grants: string[] | undefined = res.locals.employeePermissions;
    if (grants) {
      const canDelegate = (permission: string) => grants.includes(permission) ||
        (permission.includes(':') && grants.includes(permission.split(':')[0]));
      const newPermissions = req.body?.permissions;
      if (actor?.id === req.params.id ||
        (target.permissions ?? []).some((permission) => !canDelegate(permission)) ||
        (newPermissions !== undefined && (!Array.isArray(newPermissions) ||
          newPermissions.some((permission) => typeof permission !== 'string' || !canDelegate(permission))))) {
        res.status(403).json({ success: false, message: 'You can only manage other employees within your assigned access' });
        return;
      }
    }
    next();
  } catch {
    res.status(400).json({ success: false, message: 'Invalid employee account' });
  }
};

for (const [moduleKey, role] of Object.entries(employeeManagementModules)) {
  const path = `/workspace/${moduleKey}`;
  const target = constrainTarget(role);
  router.get(path, authMiddleware, adminOrEmployeePermission(moduleKey, 'view'), (req, res) => {
    req.query.role = role;
    return getEmployeesByRole(req, res);
  });
  router.post(path, authMiddleware, adminOrEmployeePermission(moduleKey, 'create'), (req, res) => {
    req.body = { ...req.body, role, permissions: [] };
    return createEmployee(req, res);
  });
  router.put(`${path}/:id`, authMiddleware, adminOrEmployeePermission(moduleKey, 'edit'), target, (req, res) => {
    if (res.locals.employeePermissions) delete req.body.isActive;
    return updateEmployee(req, res);
  });
  router.patch(`${path}/:id/toggle-status`, authMiddleware, adminOrEmployeePermission(moduleKey, 'status'), target, toggleEmployeeStatus);
  router.post(`${path}/:id/generate-login-link`, authMiddleware, adminOrEmployeePermission(moduleKey, 'loginLink'), target, generateLoginLink);
  router.delete(`${path}/:id`, authMiddleware, adminOrEmployeePermission(moduleKey, 'delete'), target, deleteEmployee);
}

export default router;
