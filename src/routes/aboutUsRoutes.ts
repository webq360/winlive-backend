import { Router } from 'express';
import {
  getPublicAboutUs,
  getAdminAboutUs,
  updateAdminAboutUs,
} from '../controllers/aboutUsController';
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Public: Mobile App fetches About Us content
router.get('/', getPublicAboutUs);

// Admin endpoints
router.get('/admin', authMiddleware as any, adminOnly as any, getAdminAboutUs);
router.put('/admin', authMiddleware as any, adminOnly as any, updateAdminAboutUs);

export default router;
