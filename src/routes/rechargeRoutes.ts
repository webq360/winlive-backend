import { Router } from 'express';
import {
  getAllRecharges,
  getRechargeStats,
  getRechargeById,
  completeRecharge,
  cancelRecharge,
  createRecharge,
  deleteRecharge,
} from '../controllers/rechargeController';
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/stats', authMiddleware as any, adminOnly as any, getRechargeStats);
router.get('/', authMiddleware as any, adminOnly as any, getAllRecharges);
router.get('/:id', authMiddleware as any, adminOnly as any, getRechargeById);
router.post('/', authMiddleware as any, createRecharge);
router.patch('/:id/complete', authMiddleware as any, adminOnly as any, completeRecharge);
router.patch('/:id/cancel', authMiddleware as any, adminOnly as any, cancelRecharge);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteRecharge);

export default router;

