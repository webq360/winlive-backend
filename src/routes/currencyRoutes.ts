import { Router } from 'express';
import {
  getAllCurrencies,
  getCurrencyById,
  createCurrency,
  updateCurrency,
  deleteCurrency,
  setDefaultCurrency,
} from '../controllers/currencyController';

const router = Router();

router.get('/', getAllCurrencies);
router.get('/:id', getCurrencyById);
router.post('/', createCurrency);
router.put('/:id', updateCurrency);
router.delete('/:id', deleteCurrency);
router.patch('/:id/set-default', setDefaultCurrency);

export default router;

