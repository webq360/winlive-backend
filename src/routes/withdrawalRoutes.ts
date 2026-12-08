import { Router } from 'express';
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
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/stats', authMiddleware as any, adminOnly as any, getWithdrawalStats);
router.get('/my', authMiddleware as any, getMyWithdrawals);
router.get('/', authMiddleware as any, adminOnly as any, getAllWithdrawals);
router.get('/:id', authMiddleware as any, adminOnly as any, getWithdrawalById);
router.post('/', authMiddleware as any, createWithdrawal);
router.patch('/:id/accept', authMiddleware as any, adminOnly as any, acceptWithdrawal);
router.patch('/:id/reject', authMiddleware as any, adminOnly as any, rejectWithdrawal);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteWithdrawal);

export default router;
