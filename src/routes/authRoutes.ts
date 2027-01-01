import multer from 'multer';
import { serveRecording } from '../services/liveness';
import { Router } from 'express';
import {
  userRegister,
  userLogin,
  googleCheck,
  googleLogin,
  adminRegister,
  adminLogin,
  logout,
  getCurrentUser,
  getCurrentAdmin,
  requestUserPasswordReset,
  resetUserPassword,
  setUserPassword,
  setUserPayPassword,
  verifyUserPayPassword,
  requestBindEmailOtp,
  confirmBindEmail,
  verifyUserEmail,
  requestAdminPasswordReset,
  resetAdminPassword,
  updateUserProfile,
  beginLiveness,
  getVerificationStatus,
  submitHostVerification,
  adminGetVerifications,
  adminApproveVerification,
  adminRejectVerification,
  adminRevokeVerification,
  getReferralStats,
  claimReferralReward,
  bindReferralCode,
  getAgencyList,
  joinAgencyRequest,
  leaveAgency,
  getHostCenterData,
  getHostWorkDetails,
  getHostDailyDetails,
  getHostTopSupporters,
  addHostRoomPartner,
  removeHostRoomPartner,
} from '../controllers/authController';
import {
  validateUserRegistration,
  validateUserLogin,
  validateAdminRegistration,
  validateAdminLogin,
  validateEmail,
  validatePasswordReset,
  validateEmailVerification,
  validate,
} from '../utils/validators';
import { authMiddleware, userOnly, adminOnly, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// USER ROUTES
/**
 * POST /api/auth/user/register
 * Register a new user
 */
router.post(
  '/user/register',
  validateUserRegistration(),
  validate,
  userRegister
);

/**
 * POST /api/auth/user/login
 * Login user
 */
router.post(
  '/user/login',
  validateUserLogin(),
  validate,
  userLogin
);

/**
 * POST /api/auth/user/google-check
 * Check if Google user already exists
 */
router.post(
  '/user/google-check',
  googleCheck
);

/**
 * POST /api/auth/user/google-login
 * Login / Register user via Google OAuth
 */
router.post(
  '/user/google-login',
  googleLogin
);

/**
 * GET /api/auth/user/me
 * Get current user (requires auth)
 */
router.get('/user/me', authMiddleware as any, userOnly as any, getCurrentUser);

/**
 * PUT /api/auth/user/profile
 * Update current user's profile
 */
router.put('/user/profile', authMiddleware as any, userOnly as any, updateUserProfile);

/**
 * POST /api/auth/user/set-password
 * Set or update authenticated user's login password
 */
router.post('/user/set-password', authMiddleware as any, userOnly as any, setUserPassword);

/**
 * POST /api/auth/user/set-pay-password & /api/auth/user/verify-pay-password
 * Set, update, or verify 6-digit Pay PIN
 */
router.post('/user/set-pay-password', authMiddleware as any, userOnly as any, setUserPayPassword);
router.post('/user/verify-pay-password', authMiddleware as any, userOnly as any, verifyUserPayPassword);

/**
 * POST /api/auth/user/bind-email/request-otp & /api/auth/user/bind-email/confirm
 * Request OTP and confirm email binding/verification
 */
router.post('/user/bind-email/request-otp', authMiddleware as any, userOnly as any, requestBindEmailOtp);
router.post('/user/bind-email/confirm', authMiddleware as any, userOnly as any, confirmBindEmail);

/**
 * POST /api/auth/user/liveness
 * Start a three-step motion challenge
 */
router.post('/user/liveness', authMiddleware as any, userOnly as any, beginLiveness);
router.get('/admin/verifications/:id/recording', authMiddleware, adminOrEmployeePermission('hostVerifications', 'view'), serveRecording);

/**
 * GET /api/auth/user/verification-status
 * Get current verification status, docs, & perks
 */
router.get('/user/verification-status', authMiddleware as any, userOnly as any, getVerificationStatus);

/**
 * POST /api/auth/user/submit-verification
 * Submit the challenge evidence and private recording
 */
router.post('/user/submit-verification', authMiddleware as any, userOnly as any,
  multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: 50 * 1024 * 1024, fields: 4, fieldSize: 8192 } }).single('recording'),
  submitHostVerification);

/**
 * ADMIN VERIFICATION ROUTES
 */
router.get('/admin/verifications', authMiddleware, adminOrEmployeePermission('hostVerifications', 'view'), adminGetVerifications);
router.post('/admin/verifications/:id/approve', authMiddleware, adminOrEmployeePermission('hostVerifications', 'approve'), adminApproveVerification);
router.post('/admin/verifications/:id/reject', authMiddleware, adminOrEmployeePermission('hostVerifications', 'reject'), adminRejectVerification);
router.post('/admin/verifications/:id/revoke', authMiddleware, adminOrEmployeePermission('hostVerifications', 'reject'), adminRevokeVerification);

/**
 * GET /api/auth/user/referral-stats
 * Get referral stats & earnings
 */
router.get('/user/referral-stats', authMiddleware as any, userOnly as any, getReferralStats);

/**
 * POST /api/auth/user/referral-claim
 * Claim unclaimed referral coins
 */
router.post('/user/referral-claim', authMiddleware as any, userOnly as any, claimReferralReward);

/**
 * POST /api/auth/user/referral-bind
 * Bind friend's invitation code
 */
router.post('/user/referral-bind', authMiddleware as any, userOnly as any, bindReferralCode);

/**
 * GET /api/auth/user/host-application
 * Get host application status & verified details
 */
/**
 * GET /api/auth/agency/list
 * List of official agencies with search support
 */
router.get('/agency/list', getAgencyList);

/**
 * POST /api/auth/agency/join
 * Join / Apply to an agency
 */
router.post('/agency/join', authMiddleware as any, userOnly as any, joinAgencyRequest);

/**
 * POST /api/auth/agency/leave
 * Remove / Leave current agency
 */
router.post('/agency/leave', authMiddleware as any, userOnly as any, leaveAgency);

/**
 * GET /api/auth/host/center
 * Host center dynamic statistics
 */
router.get('/host/center', authMiddleware as any, userOnly as any, getHostCenterData);

/**
 * GET /api/auth/host/work-details
 * Host full working details with filter ranges (7d, 30d, 1y, lifetime, custom)
 */
router.get('/host/work-details', authMiddleware as any, userOnly as any, getHostWorkDetails);

/**
 * GET /api/auth/host/daily-details
 * Host detailed daily rewards, gift transactions & violations for a specific date
 */
router.get('/host/daily-details', authMiddleware as any, userOnly as any, getHostDailyDetails);

/**
 * GET /api/auth/host/top-supporters
 * Host full top supporters / gifters leaderboard (range=all|30d|7d|today)
 */
router.get('/host/top-supporters', authMiddleware as any, userOnly as any, getHostTopSupporters);

/**
 * POST /api/auth/host/room-partners/add
 * Add a Room Partner (Room Admin) to the host's room from Host Center
 */
router.post('/host/room-partners/add', authMiddleware as any, userOnly as any, addHostRoomPartner);

/**
 * POST /api/auth/host/room-partners/remove
 * Remove a Room Partner (Room Admin) from the host's room from Host Center
 */
router.post('/host/room-partners/remove', authMiddleware as any, userOnly as any, removeHostRoomPartner);

/**
 * POST /api/auth/user/logout
 * Logout user
 */
router.post('/user/logout', authMiddleware as any, userOnly as any, logout);

// ADMIN ROUTES
/**
 * POST /api/auth/admin/register
 * Register a new admin (restricted access)
 */
router.post(
  '/admin/register',
  authMiddleware as any,
  adminOnly as any,
  validateAdminRegistration(),
  validate,
  adminRegister
);

/**
 * POST /api/auth/admin/login
 * Login admin
 */
router.post(
  '/admin/login',
  validateAdminLogin(),
  validate,
  adminLogin
);

/**
 * GET /api/auth/admin/me
 * Get current admin (requires auth)
 */
router.get('/admin/me', authMiddleware as any, adminOnly as any, getCurrentAdmin);

/**
 * POST /api/auth/admin/logout
 * Logout admin
 */
router.post('/admin/logout', authMiddleware as any, adminOnly as any, logout);

// PASSWORD RESET ROUTES
/**
 * POST /api/auth/user/forgot-password
 * Request password reset link (User)
 */
router.post(
  '/user/forgot-password',
  validateEmail(),
  validate,
  requestUserPasswordReset
);

/**
 * POST /api/auth/user/reset-password
 * Reset password with token (User)
 */
router.post(
  '/user/reset-password',
  validatePasswordReset(),
  validate,
  resetUserPassword
);

/**
 * POST /api/auth/admin/forgot-password
 * Request password reset link (Admin)
 */
router.post(
  '/admin/forgot-password',
  validateEmail(),
  validate,
  requestAdminPasswordReset
);

/**
 * POST /api/auth/admin/reset-password
 * Reset password with token (Admin)
 */
router.post(
  '/admin/reset-password',
  validatePasswordReset(),
  validate,
  resetAdminPassword
);

// EMAIL VERIFICATION ROUTES
/**
 * POST /api/auth/user/verify-email
 * Verify email with token
 */
router.post(
  '/user/verify-email',
  validateEmailVerification(),
  validate,
  verifyUserEmail
);

/**
 * POST /api/auth/user/save-fcm-token
 * Save Firebase Cloud Messaging token for push notifications
 */
router.post(
  '/user/save-fcm-token',
  authMiddleware as any,
  userOnly as any,
  async (req: any, res: any) => {
    try {
      const { fcmToken } = req.body;
      const targetUserId = req.user?.id;

      if (!fcmToken) {
        return res.status(400).json({ success: false, message: 'FCM token is required' });
      }

      if (!targetUserId) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }

      const { User } = require('../models/User');
      const user = await User.findByIdAndUpdate(
        targetUserId,
        { fcmToken: String(fcmToken) },
        { new: true }
      );

      res.json({
        success: true,
        message: 'FCM token saved successfully',
        data: { fcmToken: user?.fcmToken },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

export default router;
