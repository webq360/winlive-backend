import express from 'express';
import { authMiddleware, adminOnly } from '../middleware/auth';
import {
  createEmployee,
  getEmployeesByRole,
  getEmployeeById,
  updateEmployee,
  toggleEmployeeStatus,
  generateLoginLink,
  verifyLoginToken,
  deleteEmployee,
  oneClickLogin,
} from '../controllers/employeeController';

const router = express.Router();

// Public employee token verification (one-click login)
router.post('/verify-login-token', verifyLoginToken);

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
