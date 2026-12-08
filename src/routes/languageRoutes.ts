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
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Public: Get active languages + translations for Mobile App
router.get('/', getActiveLanguages);

// Admin endpoints (strictly require Admin/Superadmin JWT)
router.get('/admin', authMiddleware as any, adminOnly as any, getAllLanguages);
router.get('/admin/:id', authMiddleware as any, adminOnly as any, getLanguageById);
router.post('/admin', authMiddleware as any, adminOnly as any, createLanguage);
router.put('/admin/:id', authMiddleware as any, adminOnly as any, updateLanguage);
router.patch('/admin/:id/toggle-status', authMiddleware as any, adminOnly as any, toggleLanguageStatus);
router.patch('/admin/:id/set-default', authMiddleware as any, adminOnly as any, setDefaultLanguage);
router.delete('/admin/:id', authMiddleware as any, adminOnly as any, deleteLanguage);

export default router;
