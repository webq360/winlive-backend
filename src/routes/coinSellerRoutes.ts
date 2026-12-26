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
  getPublicCoinSellers,
} from '../controllers/coinSellerController';
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// ========== USER ROUTES (Require Authentication) ==========
router.get('/packages', getCoinSellerPackages);
router.get('/public', getPublicCoinSellers);
router.get('/sale-rate', getCoinSellerSaleRate);
router.put('/sale-rate', authMiddleware as any, adminOnly as any, (_req, res) => {
  res.status(405).set('Allow', 'GET').json({ success: false, message: 'Manage coin pricing in Settings.' });
});
router.post('/deposit-request', authMiddleware, submitCoinSellerDepositRequest);
router.get('/lookup-user/:id', authMiddleware, lookupRecipientUser);
router.post('/record-sale', authMiddleware, recordCoinSale);
router.get('/sales-history', authMiddleware, getSellingHistory);
router.get('/buying-history', authMiddleware, getBuyingHistory);
router.post('/apply', authMiddleware, submitCoinSellerApplication);
router.get('/my-application', authMiddleware, getMyCoinSellerApplication);
router.get('/dashboard', authMiddleware, getCoinSellerDashboard);

// ========== ADMIN ROUTES (Coin Seller Management) ==========
router.get('/', authMiddleware, adminOrEmployeePermission('coinSeller', 'view'), getCoinSellers);
router.get('/list', authMiddleware, adminOrEmployeePermission('coinSeller', 'view'), getCoinSellers);
router.get('/eligible-agency-owners', authMiddleware, adminOrEmployeePermission('coinSeller', 'create'), getEligibleAgencyOwnersForCoinSeller);
router.get('/:id', authMiddleware, adminOrEmployeePermission('coinSeller', 'view'), getCoinSellerById);
router.post('/', authMiddleware, adminOrEmployeePermission('coinSeller', 'create'), createCoinSeller);
router.post('/create', authMiddleware, adminOrEmployeePermission('coinSeller', 'create'), createCoinSeller);
router.post('/:id/transfer-stock', authMiddleware, adminOrEmployeePermission('coinSeller', 'coins'), transferStock);
router.put('/:id', authMiddleware, adminOrEmployeePermission('coinSeller', 'edit'), updateCoinSeller);
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('coinSeller', 'edit'), updateCoinSellerStatus);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('coinSeller', 'delete'), deleteCoinSeller);

// ========== ADMIN ROUTES (Application Management) ==========
router.get('/applications/list', authMiddleware as any, adminOnly as any, getCoinSellerApplications); // Must be before /:id to avoid conflict
router.get('/applications/:id', authMiddleware as any, adminOnly as any, getCoinSellerApplicationById);
router.post('/applications/:id/approve', authMiddleware as any, adminOnly as any, approveCoinSellerApplication);
router.post('/applications/:id/reject', authMiddleware as any, adminOnly as any, rejectCoinSellerApplication);
router.delete('/applications/:id', authMiddleware as any, adminOnly as any, deleteCoinSellerApplication);

export default router;
