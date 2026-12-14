import { Router } from 'express';
import {
  submitBDApplication,
  getMyBDApplication,
  getBDDashboard,
  getBDApplications,
  getBDApplicationById,
  approveBDApplication,
  rejectBDApplication,
  deleteBDApplication,
  getBDs,
  createBD,
  updateBD,
  updateBDStatus,
  deleteBD,
  getEligibleAgencyOwnersForBD,
  getPendingAgencies,
  approveAgencyJoinRequest,
  rejectAgencyJoinRequest,
  requestJoinBDM,
  cancelBDMJoinRequest,
  updateMyBDSettings,
} from '../controllers/bdController';
import { authMiddleware, adminOnly, adminOrEmployeePermission } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';

const router = Router();

// ==================== USER ROUTES ====================

/**
 * @route   POST /api/bd/apply
 * @desc    Submit BD application (Agency Owners only)
 * @access  Private (User)
 */
router.post('/apply', authMiddleware, submitBDApplication);
router.put(
  '/my-settings',
  authMiddleware,
  uploadImage.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'avatar', maxCount: 1 },
  ]),
  updateMyBDSettings
);

/**
 * @route   GET /api/bd/my-application
 * @desc    Get my BD application status
 * @access  Private (User)
 */
router.get('/my-application', authMiddleware, getMyBDApplication);

/**
 * @route   GET /api/bd/dashboard
 * @desc    Get BD dashboard data (referrals, earnings, stats)
 * @access  Private (Approved BD only)
 */
router.get('/dashboard', authMiddleware, getBDDashboard);

// BDM Join Endpoints for BD leaders
router.post('/join-bdm', authMiddleware, requestJoinBDM);
router.post('/cancel-bdm-join', authMiddleware, cancelBDMJoinRequest);

/**
 * @route   GET /api/bd/pending-agencies
 * @desc    Get pending agency join requests under this BD
 * @access  Private (Approved BD only)
 */
router.get('/pending-agencies', authMiddleware, getPendingAgencies);

/**
 * @route   POST /api/bd/agencies/:agencyId/approve
 * @desc    Approve agency join request
 * @access  Private (Approved BD only)
 */
router.post('/agencies/:agencyId/approve', authMiddleware, approveAgencyJoinRequest);

/**
 * @route   POST /api/bd/agencies/:agencyId/reject
 * @desc    Reject agency join request
 * @access  Private (Approved BD only)
 */
router.post('/agencies/:agencyId/reject', authMiddleware, rejectAgencyJoinRequest);

// ==================== ACTIVE BD MANAGEMENT ROUTES ====================

/**
 * @route   GET /api/bd/list
 * @desc    Get all active BD members
 * @access  Private (Admin)
 */
router.get('/list', authMiddleware, adminOrEmployeePermission('bd', 'view'), getBDs);

/**
 * @route   POST /api/bd/create
 * @desc    Create BD member manually
 * @access  Private (Admin)
 */
router.post('/create', authMiddleware, adminOrEmployeePermission('bd', 'create'), createBD);

/**
 * @route   GET /api/bd/eligible-agency-owners
 * @desc    Get eligible agency owners for BD creation
 * @access  Private (Admin)
 */
router.get('/eligible-agency-owners', authMiddleware, adminOrEmployeePermission('bd', 'create'), getEligibleAgencyOwnersForBD);

/**
 * @route   PUT /api/bd/:id
 * @desc    Update BD member
 * @access  Private (Admin)
 */
router.put('/:id', authMiddleware, adminOrEmployeePermission('bd', 'edit'), updateBD);

/**
 * @route   PATCH /api/bd/:id/status
 * @desc    Update BD member status
 * @access  Private (Admin)
 */
router.patch('/:id/status', authMiddleware, adminOrEmployeePermission('bd', 'edit'), updateBDStatus);

/**
 * @route   DELETE /api/bd/member/:id
 * @desc    Delete BD member
 * @access  Private (Admin)
 */
router.delete('/member/:id', authMiddleware, adminOrEmployeePermission('bd', 'delete'), deleteBD);

// ==================== ADMIN APPLICATION ROUTES ====================

/**
 * @route   GET /api/bd/applications/list
 * @desc    Get all BD applications (with search, filter, pagination)
 * @access  Private (Admin)
 */
router.get('/applications/list', authMiddleware as any, adminOnly as any, getBDApplications);

/**
 * @route   GET /api/bd/applications/:id
 * @desc    Get BD application by ID
 * @access  Private (Admin)
 */
router.get('/applications/:id', authMiddleware as any, adminOnly as any, getBDApplicationById);

/**
 * @route   POST /api/bd/applications/:id/approve
 * @desc    Approve BD application
 * @access  Private (Admin)
 */
router.post('/applications/:id/approve', authMiddleware as any, adminOnly as any, approveBDApplication);

/**
 * @route   POST /api/bd/applications/:id/reject
 * @desc    Reject BD application
 * @access  Private (Admin)
 */
router.post('/applications/:id/reject', authMiddleware as any, adminOnly as any, rejectBDApplication);

/**
 * @route   DELETE /api/bd/applications/:id
 * @desc    Delete BD application
 * @access  Private (Admin)
 */
router.delete('/applications/:id', authMiddleware as any, adminOnly as any, deleteBDApplication);

export default router;
