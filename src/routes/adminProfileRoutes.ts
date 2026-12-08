import { Router } from 'express';
import {
  getAdminProfile,
  updateAdminProfile,
  changeAdminPassword,
  toggleAdmin2FA,
  getTopbarSummary,
} from '../controllers/adminProfileController';
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// All admin profile & dashboard summary routes require verified Admin/Superadmin JWT
router.get('/profile', authMiddleware as any, adminOnly as any, getAdminProfile);
router.get('/topbar-summary', authMiddleware as any, adminOnly as any, getTopbarSummary);
router.get('/notifications', authMiddleware as any, adminOnly as any, getTopbarSummary);
router.put('/profile', authMiddleware as any, adminOnly as any, updateAdminProfile);
router.put('/profile/password', authMiddleware as any, adminOnly as any, changeAdminPassword);
router.put('/profile/2fa', authMiddleware as any, adminOnly as any, toggleAdmin2FA);

export default router;

