import { Router } from 'express';
import { authMiddleware, userOnly } from '../middleware/auth';
import {
  getWalletSummary,
  getWalletHistory,
  convertBalance,
  requestWithdrawal,
  cancelWithdrawalByUser,
  getWithdrawalQuote,
} from '../controllers/walletController';

const router = Router();

// All wallet endpoints require authenticated user session
router.use(authMiddleware as any);
router.use(userOnly as any);

router.get('/summary', getWalletSummary);
router.get('/history', getWalletHistory);
router.get('/withdraw/quote', getWithdrawalQuote);
router.post('/convert', convertBalance);
router.post('/withdraw', requestWithdrawal);
router.post('/withdraw/:id/cancel', cancelWithdrawalByUser);

export default router;
