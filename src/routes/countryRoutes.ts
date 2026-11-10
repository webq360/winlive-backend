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
import { optionalAuth } from '../middleware/auth';

const router = Router();

// Public: Get active countries for Mobile App
router.get('/', getActiveCountries);

// Admin endpoints (with optionalAuth to allow dashboard requests)
router.get('/admin', optionalAuth as any, getAllCountries);
router.get('/admin/:id', optionalAuth as any, getCountryById);
router.post('/admin', optionalAuth as any, createCountry);
router.put('/admin/:id', optionalAuth as any, updateCountry);
router.patch('/admin/:id/toggle-status', optionalAuth as any, toggleCountryStatus);
router.patch('/admin/:id/set-default', optionalAuth as any, setDefaultCountry);
router.delete('/admin/:id', optionalAuth as any, deleteCountry);

export default router;

