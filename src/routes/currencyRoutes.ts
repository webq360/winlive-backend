import { Router } from 'express';
import {
  getAllCurrencies,
  getCurrencyById,
  createCurrency,
  updateCurrency,
  deleteCurrency,
  setDefaultCurrency,
  getRateSyncStatus,
  refreshInternationalRates,
} from '../controllers/currencyController';

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

router.get('/', getAllCurrencies);
router.get('/employee', authMiddleware, adminOrEmployeePermission('currency', 'view'), getAllCurrencies);
router.get('/rates/status', authMiddleware, adminOrEmployeePermission('currency', 'view'), getRateSyncStatus);
router.post('/rates/sync', authMiddleware, adminOrEmployeePermission('currency', 'edit'), adminOrEmployeePermission('currency', 'create'), refreshInternationalRates);
router.get('/:id', getCurrencyById);
router.post('/', authMiddleware, adminOrEmployeePermission('currency', 'create'), createCurrency);
router.put('/:id', authMiddleware, adminOrEmployeePermission('currency', 'edit'), updateCurrency);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('currency', 'delete'), deleteCurrency);
router.patch('/:id/set-default', authMiddleware, adminOrEmployeePermission('currency', 'edit'), setDefaultCurrency);

export default router;

