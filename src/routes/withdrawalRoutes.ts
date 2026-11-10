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
import { authMiddleware, optionalAuth } from '../middleware/auth';

const router = Router();

router.get('/stats', getWithdrawalStats);
router.get('/my', authMiddleware as any, getMyWithdrawals);
router.get('/', getAllWithdrawals);
router.get('/:id', getWithdrawalById);
router.post('/', optionalAuth as any, createWithdrawal);
router.patch('/:id/accept', acceptWithdrawal);
router.patch('/:id/reject', rejectWithdrawal);
router.delete('/:id', deleteWithdrawal);

export default router;
