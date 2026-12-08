import { Router } from 'express';
import {
  getAllPaymentMethods,
  getPaymentMethodStats,
  getPaymentMethodById,
  createPaymentMethod,
  updatePaymentMethod,
  togglePaymentMethodStatus,
  deletePaymentMethod,
} from '../controllers/paymentMethodController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/stats', authMiddleware as any, adminOnly as any, getPaymentMethodStats);
router.get('/', getAllPaymentMethods);
router.get('/:id', getPaymentMethodById);
router.post('/', authMiddleware as any, adminOnly as any, createPaymentMethod);
router.put('/:id', authMiddleware as any, adminOnly as any, updatePaymentMethod);
router.patch('/:id/toggle-status', authMiddleware as any, adminOnly as any, togglePaymentMethodStatus);
router.delete('/:id', authMiddleware as any, adminOnly as any, deletePaymentMethod);

export default router;
