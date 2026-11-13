import express from 'express';
import { authMiddleware, adminOnly } from '../middleware/auth';
import { verifyAccessToken } from '../utils/jwt';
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

// Helper middleware: allows admin token, or development fallback
const adminOrDevAuth = (req: any, res: any, next: any) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (token) {
    try {
      const decoded = verifyAccessToken(token);
      req.user = decoded;
      return next();
    } catch (_) {}
  }
  // Allow dev testing fallback if in development mode
  if (process.env.NODE_ENV !== 'production') {
    req.user = { id: 'admin-dev', role: 'admin' };
    return next();
  }
  return authMiddleware(req, res, () => adminOnly(req, res, next));
};

// Public routes
router.post('/verify-login-token', verifyLoginToken);
router.get('/', getEmployeesByRole);

// Management routes
router.post('/', adminOrDevAuth as any, createEmployee);
router.get('/:id', adminOrDevAuth as any, getEmployeeById);
router.put('/:id', adminOrDevAuth as any, updateEmployee);
router.patch('/:id/toggle-status', adminOrDevAuth as any, toggleEmployeeStatus);
router.post('/:id/generate-login-link', adminOrDevAuth as any, generateLoginLink);
router.post('/:id/one-click-login', adminOrDevAuth as any, oneClickLogin);
router.delete('/:id', adminOrDevAuth as any, deleteEmployee);

export default router;
