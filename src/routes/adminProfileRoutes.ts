import { Router } from 'express';
import {
  getAdminProfile,
  updateAdminProfile,
  changeAdminPassword,
  toggleAdmin2FA,
  getTopbarSummary,
} from '../controllers/adminProfileController';
import { authMiddleware, optionalAuth } from '../middleware/auth';

const router = Router();

// Read routes support token decoding with fallback; mutating routes strictly require authenticated admin
router.get('/profile', optionalAuth as any, getAdminProfile);
router.get('/topbar-summary', optionalAuth as any, getTopbarSummary);
router.get('/notifications', optionalAuth as any, getTopbarSummary);
router.put('/profile', authMiddleware as any, updateAdminProfile);
router.put('/profile/password', authMiddleware as any, changeAdminPassword);
router.put('/profile/2fa', authMiddleware as any, toggleAdmin2FA);

export default router;

