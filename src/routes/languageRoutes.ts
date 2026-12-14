import { Router } from 'express';
import {
  getActiveLanguages,
  getAllLanguages,
  getLanguageById,
  createLanguage,
  updateLanguage,
  toggleLanguageStatus,
  setDefaultLanguage,
  deleteLanguage,
} from '../controllers/languageController';
import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Public: Get active languages + translations for Mobile App
router.get('/', getActiveLanguages);

// Admin endpoints (strictly require Admin/Superadmin JWT)
router.get('/admin', authMiddleware, adminOrEmployeePermission('languages', 'view'), getAllLanguages);
router.get('/admin/:id', authMiddleware, adminOrEmployeePermission('languages', 'view'), getLanguageById);
router.post('/admin', authMiddleware, adminOrEmployeePermission('languages', 'create'), createLanguage);
router.put('/admin/:id', authMiddleware, adminOrEmployeePermission('languages', 'edit'), updateLanguage);
router.patch('/admin/:id/toggle-status', authMiddleware, adminOrEmployeePermission('languages', 'edit'), toggleLanguageStatus);
router.patch('/admin/:id/set-default', authMiddleware, adminOrEmployeePermission('languages', 'edit'), setDefaultLanguage);
router.delete('/admin/:id', authMiddleware, adminOrEmployeePermission('languages', 'delete'), deleteLanguage);

export default router;
