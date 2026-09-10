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
  verifyUserEmail,
  requestAdminPasswordReset,
  resetAdminPassword,
  updateUserProfile,
  verifyHost,
  getReferralStats,
  claimReferralReward,
  bindReferralCode,
  getHostApplicationStatus,
  applyBecomeHost,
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
import { authMiddleware, userOnly, adminOnly } from '../middleware/auth';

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
 * POST /api/auth/user/verify-host
 * Verify host identity
 */
router.post('/user/verify-host', authMiddleware as any, userOnly as any, verifyHost);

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
router.get('/user/host-application', authMiddleware as any, userOnly as any, getHostApplicationStatus);

/**
 * POST /api/auth/user/apply-host
 * Apply to become an official host
 */
router.post('/user/apply-host', authMiddleware as any, userOnly as any, applyBecomeHost);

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

export default router;
