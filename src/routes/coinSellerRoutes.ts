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
  getCoinSellerSaleRate,
  updateCoinSellerSaleRate,
  getPublicCoinSellers,
} from '../controllers/coinSellerController';
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// ========== USER ROUTES (Require Authentication) ==========
router.get('/packages', getCoinSellerPackages);
router.get('/public', getPublicCoinSellers);
router.get('/sale-rate', getCoinSellerSaleRate);
router.put('/sale-rate', authMiddleware as any, adminOnly as any, updateCoinSellerSaleRate);
router.post('/deposit-request', authMiddleware, submitCoinSellerDepositRequest);
router.get('/lookup-user/:id', authMiddleware, lookupRecipientUser);
router.post('/record-sale', authMiddleware, recordCoinSale);
router.get('/sales-history', authMiddleware, getSellingHistory);
router.get('/buying-history', authMiddleware, getBuyingHistory);
router.post('/apply', authMiddleware, submitCoinSellerApplication);
router.get('/my-application', authMiddleware, getMyCoinSellerApplication);
router.get('/dashboard', authMiddleware, getCoinSellerDashboard);

// ========== ADMIN ROUTES (Coin Seller Management) ==========
router.get('/', authMiddleware as any, adminOnly as any, getCoinSellers);
router.get('/list', authMiddleware as any, adminOnly as any, getCoinSellers);
router.get('/eligible-agency-owners', authMiddleware as any, adminOnly as any, getEligibleAgencyOwnersForCoinSeller);
router.get('/:id', authMiddleware as any, adminOnly as any, getCoinSellerById);
router.post('/', authMiddleware as any, adminOnly as any, createCoinSeller);
router.post('/create', authMiddleware as any, adminOnly as any, createCoinSeller);
router.post('/:id/transfer-stock', authMiddleware as any, adminOnly as any, transferStock);
router.put('/:id', authMiddleware as any, adminOnly as any, updateCoinSeller);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, updateCoinSellerStatus);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteCoinSeller);

// ========== ADMIN ROUTES (Application Management) ==========
router.get('/applications/list', authMiddleware as any, adminOnly as any, getCoinSellerApplications); // Must be before /:id to avoid conflict
router.get('/applications/:id', authMiddleware as any, adminOnly as any, getCoinSellerApplicationById);
router.post('/applications/:id/approve', authMiddleware as any, adminOnly as any, approveCoinSellerApplication);
router.post('/applications/:id/reject', authMiddleware as any, adminOnly as any, rejectCoinSellerApplication);
router.delete('/applications/:id', authMiddleware as any, adminOnly as any, deleteCoinSellerApplication);

export default router;
