import { Router } from 'express';
import type { AuthenticatedRequest } from '../types';
import {
  getAllRecharges,
  getRechargeStats,
  getRechargeById,
  completeRecharge,
  cancelRecharge,
  createRecharge,
  deleteRecharge,
} from '../controllers/rechargeController';
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/stats', authMiddleware, adminOrEmployeePermission('topups', 'view'), getRechargeStats);
router.get('/', authMiddleware, adminOrEmployeePermission('topups', 'view'), getAllRecharges);
router.get('/:id', authMiddleware, adminOrEmployeePermission('topups', 'view'), getRechargeById);
router.post('/', authMiddleware as any, createRecharge);
router.patch('/:id/complete', authMiddleware, adminOrEmployeePermission('topups', 'approve'), (req, _res, next) => {
  const identity = (req as AuthenticatedRequest).user;
  if (identity?.type === 'employee') req.body = { ...req.body, processedBy: identity.id };
  next();
}, completeRecharge);
router.patch('/:id/cancel', authMiddleware, adminOrEmployeePermission('topups', 'reject'), (req, _res, next) => {
  const identity = (req as AuthenticatedRequest).user;
  if (identity?.type === 'employee') req.body = { ...req.body, processedBy: identity.id };
  next();
}, cancelRecharge);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteRecharge);

export default router;

