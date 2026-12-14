import { Router } from 'express';
import {
  getPublicAboutUs,
  getAdminAboutUs,
  updateAdminAboutUs,
} from '../controllers/aboutUsController';
import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Public: Mobile App fetches About Us content
router.get('/', getPublicAboutUs);

// Admin endpoints
router.get('/admin', authMiddleware, adminOrEmployeePermission('aboutUs', 'view'), getAdminAboutUs);
router.put('/admin', authMiddleware, adminOrEmployeePermission('aboutUs', 'edit'), updateAdminAboutUs);

export default router;
