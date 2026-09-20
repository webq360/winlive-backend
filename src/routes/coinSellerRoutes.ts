import { Router } from 'express';
import {
  getCoinSellers,
  getEligibleAgencyOwnersForCoinSeller,
  getCoinSellerById,
  createCoinSeller,
  updateCoinSeller,
  transferStock,
  updateCoinSellerStatus,
  deleteCoinSeller,
} from '../controllers/coinSellerController';

const router = Router();

router.get('/', getCoinSellers);
router.get('/list', getCoinSellers);
router.get('/eligible-agency-owners', getEligibleAgencyOwnersForCoinSeller);
router.get('/:id', getCoinSellerById);
router.post('/', createCoinSeller);
router.post('/create', createCoinSeller);
router.post('/:id/transfer-stock', transferStock);
router.put('/:id', updateCoinSeller);
router.patch('/:id/status', updateCoinSellerStatus);
router.delete('/:id', deleteCoinSeller);

export default router;
