import { Router } from 'express';
import {
  getAllCurrencies,
  getCurrencyById,
  createCurrency,
  updateCurrency,
  deleteCurrency,
  setDefaultCurrency,
} from '../controllers/currencyController';

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/', getAllCurrencies);
router.get('/employee', authMiddleware, adminOrEmployeePermission('currency', 'view'), getAllCurrencies);
router.get('/:id', getCurrencyById);
router.post('/', authMiddleware, adminOrEmployeePermission('currency', 'create'), createCurrency);
router.put('/:id', authMiddleware, adminOrEmployeePermission('currency', 'edit'), updateCurrency);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('currency', 'delete'), deleteCurrency);
router.patch('/:id/set-default', authMiddleware, adminOrEmployeePermission('currency', 'edit'), setDefaultCurrency);

export default router;

