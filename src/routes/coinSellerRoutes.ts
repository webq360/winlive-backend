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
  // Application methods
  submitCoinSellerApplication,
  getMyCoinSellerApplication,
  getCoinSellerDashboard,
  getCoinSellerApplications,
  getCoinSellerApplicationById,
  approveCoinSellerApplication,
  rejectCoinSellerApplication,
  deleteCoinSellerApplication,
  getCoinSellerPackages,
  submitCoinSellerDepositRequest,
  lookupRecipientUser,
  recordCoinSale,
  getSellingHistory,
  getBuyingHistory,
} from '../controllers/coinSellerController';
import { authMiddleware } from '../middleware/auth';

const router = Router();

// ========== USER ROUTES (Require Authentication) ==========
router.get('/packages', getCoinSellerPackages);
router.post('/deposit-request', authMiddleware, submitCoinSellerDepositRequest);
router.get('/lookup-user/:id', authMiddleware, lookupRecipientUser);
router.post('/record-sale', authMiddleware, recordCoinSale);
router.get('/sales-history', authMiddleware, getSellingHistory);
router.get('/buying-history', authMiddleware, getBuyingHistory);
router.post('/apply', authMiddleware, submitCoinSellerApplication);
router.get('/my-application', authMiddleware, getMyCoinSellerApplication);
router.get('/dashboard', authMiddleware, getCoinSellerDashboard);

// ========== ADMIN ROUTES (Coin Seller Management) ==========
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

// ========== ADMIN ROUTES (Application Management) ==========
router.get('/applications/list', getCoinSellerApplications); // Must be before /:id to avoid conflict
router.get('/applications/:id', getCoinSellerApplicationById);
router.post('/applications/:id/approve', approveCoinSellerApplication);
router.post('/applications/:id/reject', rejectCoinSellerApplication);
router.delete('/applications/:id', deleteCoinSellerApplication);

export default router;
