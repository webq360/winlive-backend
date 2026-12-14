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

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/stats', authMiddleware, adminOrEmployeePermission('payment-methods', 'view'), getPaymentMethodStats);
router.get('/', getAllPaymentMethods);
router.get('/employee', authMiddleware, adminOrEmployeePermission('payment-methods', 'view'), getAllPaymentMethods);
router.get('/:id', getPaymentMethodById);
router.post('/', authMiddleware, adminOrEmployeePermission('payment-methods', 'create'), createPaymentMethod);
router.put('/:id', authMiddleware, adminOrEmployeePermission('payment-methods', 'edit'), updatePaymentMethod);
router.patch('/:id/toggle-status', authMiddleware, adminOrEmployeePermission('payment-methods', 'edit'), togglePaymentMethodStatus);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('payment-methods', 'delete'), deletePaymentMethod);

export default router;
