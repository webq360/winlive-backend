import { Router } from 'express';
import {
  getActiveCountries,
  getAllCountries,
  getCountryById,
  createCountry,
  updateCountry,
  toggleCountryStatus,
  setDefaultCountry,
  deleteCountry,
} from '../controllers/countryController';
import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Public: Get active countries for Mobile App
router.get('/', getActiveCountries);

// Admin endpoints (strictly require Admin/Superadmin JWT)
router.get('/admin', authMiddleware as any, adminOnly as any, getAllCountries);
router.get('/admin/:id', authMiddleware as any, adminOnly as any, getCountryById);
router.post('/admin', authMiddleware as any, adminOnly as any, createCountry);
router.put('/admin/:id', authMiddleware as any, adminOnly as any, updateCountry);
router.patch('/admin/:id/toggle-status', authMiddleware as any, adminOnly as any, toggleCountryStatus);
router.patch('/admin/:id/set-default', authMiddleware as any, adminOnly as any, setDefaultCountry);
router.delete('/admin/:id', authMiddleware as any, adminOnly as any, deleteCountry);

export default router;

