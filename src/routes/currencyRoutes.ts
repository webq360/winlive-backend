import { Router } from 'express';
import {
  getAllCurrencies,
  getCurrencyById,
  createCurrency,
  updateCurrency,
  deleteCurrency,
  setDefaultCurrency,
} from '../controllers/currencyController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

router.get('/', getAllCurrencies);
router.get('/:id', getCurrencyById);
router.post('/', authMiddleware as any, adminOnly as any, createCurrency);
router.put('/:id', authMiddleware as any, adminOnly as any, updateCurrency);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteCurrency);
router.patch('/:id/set-default', authMiddleware as any, adminOnly as any, setDefaultCurrency);

export default router;

