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

const router = Router();

router.get('/stats', getPaymentMethodStats);
router.get('/', getAllPaymentMethods);
router.get('/:id', getPaymentMethodById);
router.post('/', createPaymentMethod);
router.put('/:id', updatePaymentMethod);
router.patch('/:id/toggle-status', togglePaymentMethodStatus);
router.delete('/:id', deletePaymentMethod);

export default router;
