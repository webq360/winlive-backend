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
import { authMiddleware } from '../middleware/auth';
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
router.put('/target-regions', updateBDMTargetRegions);

// Admin Routes
router.get('/', getBDMs);
router.get('/list', getBDMs);
router.get('/eligible-users', getEligibleBDMUsers);
router.get('/:id', getBDMById);
router.post('/', createBDM);
router.post('/create', createBDM);
router.put('/:id', updateBDM);
router.patch('/:id/status', updateBDMStatus);
router.delete('/:id', deleteBDM);

export default router;
