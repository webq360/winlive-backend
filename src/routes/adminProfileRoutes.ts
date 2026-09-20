import { Router } from 'express';
import {
  getAdminProfile,
  updateAdminProfile,
  changeAdminPassword,
  toggleAdmin2FA,
  getTopbarSummary,
} from '../controllers/adminProfileController';
import { optionalAuth } from '../middleware/auth';

const router = Router();

// Apply optionalAuth so token decoded if present or fallback gracefully
router.use(optionalAuth as any);

router.get('/profile', getAdminProfile);
router.get('/topbar-summary', getTopbarSummary);
router.get('/notifications', getTopbarSummary);
router.put('/profile', updateAdminProfile);
router.put('/profile/password', changeAdminPassword);
router.put('/profile/2fa', toggleAdmin2FA);

export default router;

