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
import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Public: Get active countries for Mobile App
router.get('/', getActiveCountries);

// Admin endpoints (strictly require Admin/Superadmin JWT)
router.get('/admin', authMiddleware, adminOrEmployeePermission('countries', 'view'), getAllCountries);
router.get('/admin/:id', authMiddleware, adminOrEmployeePermission('countries', 'view'), getCountryById);
router.post('/admin', authMiddleware, adminOrEmployeePermission('countries', 'create'), createCountry);
router.put('/admin/:id', authMiddleware, adminOrEmployeePermission('countries', 'edit'), updateCountry);
router.patch('/admin/:id/toggle-status', authMiddleware, adminOrEmployeePermission('countries', 'edit'), toggleCountryStatus);
router.patch('/admin/:id/set-default', authMiddleware, adminOrEmployeePermission('countries', 'edit'), setDefaultCountry);
router.delete('/admin/:id', authMiddleware, adminOrEmployeePermission('countries', 'delete'), deleteCountry);

export default router;

