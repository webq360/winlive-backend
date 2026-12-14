import express from 'express';
import { authMiddleware, adminOnly } from '../middleware/auth';
import {
  createEmployee,
  getEmployeesByRole,
  getEmployeeById,
  getEmployeeSession,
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

export default router;
