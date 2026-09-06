import { body, validationResult, ValidationChain } from 'express-validator';

/**
 * Validate and handle errors
 */
export const validate = (req: any, res: any, next: any) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      success: false,
      message: 'Validation failed',
      errors: errors.array(),
    });
    return;
  }
  next();
};

/**
 * User Registration Validators
 */
export const validateUserRegistration = (): ValidationChain[] => [
  body('username')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ min: 3, max: 30 })
    .withMessage('Username must be between 3 and 30 characters')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Username can only contain alphanumeric characters, underscores, and hyphens'),
  body('fullName')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Full name must be between 2 and 100 characters'),
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('password')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters'),
  body('phone')
    .optional({ checkFalsy: true })
    .trim(),
  body('gender')
    .optional({ checkFalsy: true })
    .trim(),
  body('country')
    .optional({ checkFalsy: true })
    .trim(),
  body('dateOfBirth')
    .optional({ checkFalsy: true })
    .trim(),
];

/**
 * User Login Validators
 */
export const validateUserLogin = (): ValidationChain[] => [
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
];

/**
 * Admin Registration Validators
 */
export const validateAdminRegistration = (): ValidationChain[] => [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters'),
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])/)
    .withMessage('Password must contain lowercase, uppercase, numbers, and special characters'),
  body('role')
    .optional()
    .isIn(['admin', 'moderator'])
    .withMessage('Invalid role'),
];

/**
 * Admin Login Validators
 */
export const validateAdminLogin = (): ValidationChain[] => [
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
];

/**
 * Email Validators
 */
export const validateEmail = (): ValidationChain[] => [
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
];

/**
 * Password Reset Validators
 */
export const validatePasswordReset = (): ValidationChain[] => [
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('token')
    .trim()
    .notEmpty()
    .withMessage('Reset token is required'),
  body('newPassword')
    .isLength({ min: 6 })
    .withMessage('Password must be at least 6 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('Password must contain lowercase, uppercase, and numbers'),
];

/**
 * Email Verification Validators
 */
export const validateEmailVerification = (): ValidationChain[] => [
  body('email')
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email')
    .normalizeEmail(),
  body('token')
    .trim()
    .notEmpty()
    .withMessage('Verification token is required'),
];
