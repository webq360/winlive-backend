import { Router } from 'express';
import {
  getBDMs,
  getEligibleBDMUsers,
  getBDMById,
  createBDM,
  updateBDM,
  updateBDMStatus,
  deleteBDM,
  submitBDMApplication,
  getMyBDMApplication,
  getBDMDashboard,
  getPendingBDs,
  approveBDJoinRequest,
  rejectBDJoinRequest,
  getBDMTargetRegions,
  updateBDMTargetRegions,
  updateMyBDMSettings,
} from '../controllers/bdmController';
import { authMiddleware, adminOnly } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';

const router = Router();

// User Routes
router.post('/apply', authMiddleware, submitBDMApplication);
router.put(
  '/my-settings',
  authMiddleware,
  uploadImage.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'avatar', maxCount: 1 },
  ]),
  updateMyBDMSettings
);
router.get('/my-application', authMiddleware, getMyBDMApplication);
router.get('/dashboard', authMiddleware, getBDMDashboard);
router.get('/pending-bds', authMiddleware, getPendingBDs);
router.post('/bds/:bdId/approve', authMiddleware, approveBDJoinRequest);
router.post('/bds/:bdId/reject', authMiddleware, rejectBDJoinRequest);

// Target Regions (Admin-configured, fetched dynamically by App)
router.get('/target-regions', getBDMTargetRegions);
router.put('/target-regions', authMiddleware as any, adminOnly as any, updateBDMTargetRegions);

// Admin Routes
router.get('/', authMiddleware as any, adminOnly as any, getBDMs);
router.get('/list', authMiddleware as any, adminOnly as any, getBDMs);
router.get('/eligible-users', authMiddleware as any, adminOnly as any, getEligibleBDMUsers);
router.get('/:id', authMiddleware as any, adminOnly as any, getBDMById);
router.post('/', authMiddleware as any, adminOnly as any, createBDM);
router.post('/create', authMiddleware as any, adminOnly as any, createBDM);
router.put('/:id', authMiddleware as any, adminOnly as any, updateBDM);
router.patch('/:id/status', authMiddleware as any, adminOnly as any, updateBDMStatus);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteBDM);

export default router;
