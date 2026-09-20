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

const router = Router();

router.get('/stats', getRechargeStats);
router.get('/', getAllRecharges);
router.get('/:id', getRechargeById);
router.post('/', createRecharge);
router.patch('/:id/complete', completeRecharge);
router.patch('/:id/cancel', cancelRecharge);
router.delete('/:id', deleteRecharge);

export default router;

