import { Router } from 'express';
import {
  applyForAgency,
  getMyAgencyApplication,
  getMyAgencyDetails,
  getMyAgencyDashboard,
  collectAgencyReward,
  updateMyAgencySettings,
  getPublicAgencies,
  getAdminAgencies,
  getAgencyById,
  createAdminAgency,
  updateAdminAgency,
  updateAgencyStatus,
  deleteAgency,
  getAgencyPendingHosts,
  approveHostJoinRequest,
  rejectHostJoinRequest,
  removeHostFromAgency,
  requestJoinBD,
  cancelBDJoinRequest,
} from '../controllers/agencyController';
import { authMiddleware, adminOnly } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';

const router = Router();

// ==========================================
// Mobile App User Endpoints
// ==========================================
router.post('/apply', authMiddleware as any, applyForAgency);
router.get('/my-application', authMiddleware as any, getMyAgencyApplication);
router.get('/my-agency', authMiddleware as any, getMyAgencyDetails);
router.get('/my-dashboard', authMiddleware as any, getMyAgencyDashboard);
router.post('/rewards/collect', authMiddleware as any, collectAgencyReward);
router.put('/my-agency', authMiddleware as any, uploadImage.single('logo'), updateMyAgencySettings);
router.get('/list', getPublicAgencies);

// Agency BD Join Endpoints
router.post('/join-bd', authMiddleware as any, requestJoinBD);
router.post('/cancel-bd-join', authMiddleware as any, cancelBDJoinRequest);

// Agency Host Management Endpoints
router.get('/hosts/pending', authMiddleware as any, getAgencyPendingHosts);
router.post('/hosts/:hostUserId/approve', authMiddleware as any, approveHostJoinRequest);
router.post('/hosts/:hostUserId/reject', authMiddleware as any, rejectHostJoinRequest);
router.post('/hosts/:hostUserId/remove', authMiddleware as any, removeHostFromAgency);

// ==========================================
// Admin Dashboard Endpoints

// ==========================================
router.get('/admin/list', authMiddleware as any, adminOnly as any, getAdminAgencies);
router.get('/admin/:id', authMiddleware as any, adminOnly as any, getAgencyById);
router.post('/admin/create', authMiddleware as any, adminOnly as any, createAdminAgency);
router.put('/admin/:id', authMiddleware as any, adminOnly as any, updateAdminAgency);
router.patch('/admin/:id/status', authMiddleware as any, adminOnly as any, updateAgencyStatus);
router.delete('/admin/:id', authMiddleware as any, adminOnly as any, deleteAgency);

export default router;

