import { Router } from 'express';
import {
  getAllWithdrawals,
  getWithdrawalStats,
  getWithdrawalById,
  acceptWithdrawal,
  rejectWithdrawal,
  createWithdrawal,
  deleteWithdrawal,
} from '../controllers/withdrawalController';

const router = Router();

router.get('/stats', getWithdrawalStats);
router.get('/', getAllWithdrawals);
router.get('/:id', getWithdrawalById);
router.post('/', createWithdrawal);
router.patch('/:id/accept', acceptWithdrawal);
router.patch('/:id/reject', rejectWithdrawal);
router.delete('/:id', deleteWithdrawal);

export default router;

