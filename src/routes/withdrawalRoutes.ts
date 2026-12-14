import { Router } from 'express';
import type { AuthenticatedRequest } from '../types';
import {
  getAllWithdrawals,
  getWithdrawalStats,
  getWithdrawalById,
  acceptWithdrawal,
  rejectWithdrawal,
  createWithdrawal,
  deleteWithdrawal,
  getMyWithdrawals,
} from '../controllers/withdrawalController';
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/stats', authMiddleware, adminOrEmployeePermission('withdrawals', 'view'), getWithdrawalStats);
router.get('/my', authMiddleware as any, getMyWithdrawals);
router.get('/', authMiddleware, adminOrEmployeePermission('withdrawals', 'view'), getAllWithdrawals);
router.get('/:id', authMiddleware, adminOrEmployeePermission('withdrawals', 'view'), getWithdrawalById);
router.post('/', authMiddleware as any, createWithdrawal);
router.patch('/:id/accept', authMiddleware, adminOrEmployeePermission('withdrawals', 'approve'), (req, _res, next) => {
  const identity = (req as AuthenticatedRequest).user;
  if (identity?.type === 'employee') req.body = { ...req.body, processedBy: identity.id };
  next();
}, acceptWithdrawal);
router.patch('/:id/reject', authMiddleware, adminOrEmployeePermission('withdrawals', 'reject'), (req, _res, next) => {
  const identity = (req as AuthenticatedRequest).user;
  if (identity?.type === 'employee') req.body = { ...req.body, processedBy: identity.id };
  next();
}, rejectWithdrawal);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteWithdrawal);

export default router;
