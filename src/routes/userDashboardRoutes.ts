import express from 'express';
import { authMiddleware, userOnly } from '../middleware/auth';
import {
  getDashboardOverview,
  getWalletBalance,
  getTransactionHistory,
  getEarningsBreakdown,
  getUserRooms,
  getVipStatus,
  getUserRanking,
  getUserProfile,
  updateUserProfile,
} from '../controllers/userDashboardController';

const router = express.Router();

// All routes require user authentication
router.get('/overview', authMiddleware as any, userOnly as any, getDashboardOverview);
router.get('/profile', authMiddleware as any, userOnly as any, getUserProfile);
router.put('/profile', authMiddleware as any, userOnly as any, updateUserProfile);

// Wallet Routes
router.get('/wallet/balance', authMiddleware as any, userOnly as any, getWalletBalance);
router.get('/wallet/transactions', authMiddleware as any, userOnly as any, getTransactionHistory);
router.get('/earnings/breakdown', authMiddleware as any, userOnly as any, getEarningsBreakdown);

// Rooms Routes
router.get('/rooms', authMiddleware as any, userOnly as any, getUserRooms);

// VIP Routes
router.get('/vip/status', authMiddleware as any, userOnly as any, getVipStatus);

// Rankings Routes
router.get('/rankings', authMiddleware as any, userOnly as any, getUserRanking);

export default router;
