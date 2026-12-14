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
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';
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
router.get('/', authMiddleware, adminOrEmployeePermission('bdm', 'view'), getBDMs);
router.get('/list', authMiddleware, adminOrEmployeePermission('bdm', 'view'), getBDMs);
router.get('/eligible-users', authMiddleware, adminOrEmployeePermission('bdm', 'create'), getEligibleBDMUsers);
router.get('/:id', authMiddleware, adminOrEmployeePermission('bdm', 'view'), getBDMById);
router.post('/', authMiddleware, adminOrEmployeePermission('bdm', 'create'), createBDM);
router.post('/create', authMiddleware, adminOrEmployeePermission('bdm', 'create'), createBDM);
router.put('/:id', authMiddleware, adminOrEmployeePermission('bdm', 'edit'), updateBDM);
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('bdm', 'edit'), updateBDMStatus);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('bdm', 'delete'), deleteBDM);

export default router;
