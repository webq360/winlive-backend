import { Request, Response } from 'express';
import type { AuthenticatedRequest } from '../types';
import mongoose from 'mongoose';
import { CoinSeller } from '../models/CoinSeller';
import { CoinSellerApplication } from '../models/CoinSellerApplication';
import { Agency } from '../models/Agency';
import { User } from '../models/User';
import { CoinPlan } from '../models/CoinPlan';
import { Recharge } from '../models/Recharge';
import { CoinSellerSale } from '../models/CoinSellerSale';
import { Setting } from '../models/Setting';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';

/**
 * ADMIN / USER: Get Coin Seller User Sale Rate (BDT per 1 Coin)
 * GET /api/coin-sellers/sale-rate
 */
export const getCoinSellerSaleRate = asyncHandler(async (_req: Request, res: Response) => {
  const setting = await Setting.findOne().lean();
  const rate = Number(setting?.coinSellerUserSaleRate ?? 0.10);
  return responses.ok(res, 'Coin seller user sale rate retrieved successfully', { rate });
});

/**
 * ADMIN: Update Coin Seller User Sale Rate (BDT per 1 Coin)
 * PUT /api/coin-sellers/sale-rate
 */
export const updateCoinSellerSaleRate = asyncHandler(async (req: Request, res: Response) => {
  const rate = Number(req.body?.rate);
  if (isNaN(rate) || rate <= 0) {
    return responses.badRequest(res, 'Please provide a valid positive rate');
  }
  await Setting.findOneAndUpdate(
    {},
    { $set: { coinSellerUserSaleRate: rate } },
    { upsert: true, new: true }
  );
  return responses.ok(res, 'Coin seller user sale rate updated successfully', { rate });
});

// Helper to generate unique 6-digit numeric Merchant ID (e.g. 839102)
const generate6DigitMerchantId = async (): Promise<string> => {
  for (let i = 0; i < 20; i++) {
    const candidate = Math.floor(100000 + Math.random() * 900000).toString();
    const exists = await CoinSeller.findOne({ $or: [{ merchantId: candidate }, { code: candidate }] });
    if (!exists) return candidate;
  }
  return (Date.now() % 900000 + 100000).toString();
};

/**
 * ADMIN: Get eligible Agency Owners for Coin Seller selection
 * Must be registered User, ID Verified & Approved Agency Owner
 * GET /api/coin-sellers/eligible-agency-owners
 */
export const getEligibleAgencyOwnersForCoinSeller = asyncHandler(async (_req: Request, res: Response) => {
  const agencies = await Agency.find({ status: 'approved' })
    .populate('ownerId', 'userId username fullName email phone country isPhoneVerified isEmailVerified verificationStatus')
    .sort({ createdAt: -1 });

  const existingSellers = await CoinSeller.find().select('userId agencyId');
  const existingUserIds = new Set(existingSellers.map((s) => s.userId?.toString()));
  const existingAgencyIds = new Set(existingSellers.map((s) => s.agencyId?.toString()));

  const eligibleList = agencies
    .filter((agency) => {
      const owner = agency.ownerId as any;
      if (!owner) return false;
      const ownerIdStr = owner._id ? owner._id.toString() : agency.ownerId.toString();
      const agencyIdStr = agency._id.toString();
      return !existingUserIds.has(ownerIdStr) && !existingAgencyIds.has(agencyIdStr);
    })
    .map((agency) => {
      const owner = agency.ownerId as any;
      return {
        userId: owner._id ? owner._id.toString() : agency.ownerId.toString(),
        userNumericId: owner.userId ? String(owner.userId) : '',
        name: owner.fullName || owner.username || 'Agency Owner',
        username: owner.username,
        email: owner.email || '',
        phone: owner.phone || '',
        whatsapp: owner.phone || '',
        country: owner.country || 'Bangladesh',
        agencyId: agency._id.toString(),
        agencyCode: agency.agencyCode,
        agencyName: agency.agencyName,
        isVerified: owner.verificationStatus === 'verified' || owner.isPhoneVerified || owner.isEmailVerified,
      };
    });

  return responses.ok(res, 'Eligible agency owners for Coin Seller retrieved successfully', eligibleList);
});

/**
 * ADMIN: Get all Coin Sellers with search, filter, pagination, and stats
 * GET /api/coin-sellers or GET /api/coin-sellers/list
 */
export const getCoinSellers = asyncHandler(async (req: Request, res: Response) => {
  const { search, status, page = '1', limit = '50' } = req.query;

  const query: Record<string, any> = {};

  if (status && status !== 'all') {
    query.status = status;
  }
  if (search) {
    const searchRegex = new RegExp(String(search).trim(), 'i');
    query.$or = [
      { merchantName: searchRegex },
      { ownerName: searchRegex },
      { merchantId: searchRegex },
      { code: searchRegex },
      { phone: searchRegex },
      { email: searchRegex },
      { agencyName: searchRegex },
      { agencyCode: searchRegex },
      { userNumericId: searchRegex },
    ];
  }

  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [sellers, total, totalAll, activeCount, pendingCount, suspendedCount] = await Promise.all([
    CoinSeller.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    CoinSeller.countDocuments(query),
    CoinSeller.countDocuments(),
    CoinSeller.countDocuments({ status: 'active' }),
    CoinSeller.countDocuments({ status: 'pending' }),
    CoinSeller.countDocuments({ status: 'suspended' }),
  ]);

  const allSellers = await CoinSeller.find();
  const totalStockSum = allSellers.reduce((sum, s) => sum + (s.coinBalance || 0), 0);
  const totalCoinsSoldSum = allSellers.reduce((sum, s) => sum + (s.totalCoinsSold || 0), 0);
  const totalRevenueSum = allSellers.reduce((sum, s) => sum + (s.totalRevenue || 0), 0);

  return responses.ok(res, 'Coin Sellers retrieved successfully', {
    sellers,
    stats: {
      total: totalAll,
      active: activeCount,
      pending: pendingCount,
      suspended: suspendedCount,
      totalStock: totalStockSum,
      totalCoinsSold: totalCoinsSoldSum,
      totalRevenue: totalRevenueSum,
    },
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

/**
 * ADMIN: Get single Coin Seller by ID
 */
export const getCoinSellerById = asyncHandler(async (req: Request, res: Response) => {
  const seller = await CoinSeller.findById(req.params.id);
  if (!seller) {
    return responses.notFound(res, 'Coin Seller not found');
  }
  return responses.ok(res, 'Coin Seller retrieved successfully', seller);
});

/**
 * ADMIN: Create new Coin Seller
 */
export const createCoinSeller = asyncHandler(async (req: Request, res: Response) => {
  const {
    merchantId,
    code,
    merchantName,
    ownerName,
    userId,
    userNumericId,
    email,
    phone,
    whatsapp,
    agencyId,
    agencyCode,
    agencyName,
    paymentMethods,
    coinBalance,
    discountRate,
    dailyLimit,
    status,
  } = req.body;

  if (!merchantName || !ownerName || !phone) {
    return responses.badRequest(res, 'Merchant name, owner name, and phone are required');
  }

  const generatedMerchantId =
    merchantId && merchantId.trim().length === 6 ? merchantId.trim() : await generate6DigitMerchantId();

  // Check uniqueness
  const existing = await CoinSeller.findOne({
    $or: [{ merchantId: generatedMerchantId }, { code: generatedMerchantId }],
  });
  if (existing) {
    return responses.badRequest(res, 'A Coin Seller with this Merchant ID already exists');
  }

  const paymentMethodsArr = Array.isArray(paymentMethods)
    ? paymentMethods
    : typeof paymentMethods === 'string'
    ? paymentMethods.split(',').map((p: string) => p.trim()).filter(Boolean)
    : ['bKash', 'Nagad', 'Rocket', 'Bank Transfer'];

  const seller = new CoinSeller({
    merchantId: generatedMerchantId,
    code: code || generatedMerchantId,
    merchantName: merchantName.trim(),
    ownerName: ownerName.trim(),
    userId: userId || undefined,
    userNumericId: userNumericId ? String(userNumericId) : undefined,
    email: email ? email.trim().toLowerCase() : undefined,
    phone: phone.trim(),
    whatsapp: whatsapp ? whatsapp.trim() : phone.trim(),
    agencyId: agencyId || undefined,
    agencyCode: agencyCode ? agencyCode.trim() : undefined,
    agencyName: agencyName ? agencyName.trim() : undefined,
    isVerified: true,
    paymentMethods: paymentMethodsArr,
    coinBalance: (req as AuthenticatedRequest).user?.type === 'employee' ? 0 : Number(coinBalance) || 0,
    totalCoinsSold: 0,
    totalRevenue: 0,
    discountRate: Number(discountRate) || 3.5,
    dailyLimit: Number(dailyLimit) || 2000000,
    rating: 5.0,
    status: status || 'active',
  });

  await seller.save();
  return responses.created(res, 'Coin Seller created successfully', seller);
});

/**
 * ADMIN: Transfer / Top Up Stock to Coin Seller
 */
export const transferStock = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { amount } = req.body;

  const numAmount = Number(amount);
  if (!Number.isSafeInteger(numAmount) || numAmount <= 0) {
    return responses.badRequest(res, 'Please provide a valid coin amount greater than 0');
  }

  const seller = await CoinSeller.findByIdAndUpdate(id, { $inc: { coinBalance: numAmount } }, { new: true });
  if (!seller) {
    return responses.notFound(res, 'Coin Seller not found');
  }

  return responses.ok(res, `Successfully added ${numAmount.toLocaleString()} coins to ${seller.merchantName}`, seller);
});

/**
 * ADMIN: Update Coin Seller
 */
export const updateCoinSeller = asyncHandler(async (req: Request, res: Response) => {
  const { merchantId } = req.body;

  if (merchantId) {
    const existing = await CoinSeller.findOne({
      _id: { $ne: req.params.id },
      $or: [{ merchantId }, { code: merchantId }],
    });
    if (existing) {
      return responses.badRequest(res, 'Another Coin Seller already has this Merchant ID');
    }
  }

  const isEmployee = (req as AuthenticatedRequest).user?.type === 'employee';
  const editableFields = [
    'merchantId', 'code', 'merchantName', 'ownerName', 'email', 'phone', 'whatsapp',
    'paymentMethods', 'discountRate', 'dailyLimit', 'status',
  ];
  const update = isEmployee
    ? { $set: Object.fromEntries(Object.entries(req.body).filter(([field]) => editableFields.includes(field))) }
    : req.body;
  const seller = await CoinSeller.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: isEmployee });
  if (!seller) {
    return responses.notFound(res, 'Coin Seller not found');
  }
  return responses.ok(res, 'Coin Seller updated successfully', seller);
});

/**
 * ADMIN: Update Coin Seller Status
 */
export const updateCoinSellerStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body;
  if (!['active', 'pending', 'suspended'].includes(status)) {
    return responses.badRequest(res, 'Invalid status value');
  }

  const seller = await CoinSeller.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!seller) {
    return responses.notFound(res, 'Coin Seller not found');
  }
  return responses.ok(res, `Coin Seller status updated to ${status}`, seller);
});

/**
 * ADMIN: Delete Coin Seller
 */
export const deleteCoinSeller = asyncHandler(async (req: Request, res: Response) => {
  const seller = await CoinSeller.findByIdAndDelete(req.params.id);
  if (!seller) {
    return responses.notFound(res, 'Coin Seller not found');
  }
  return responses.ok(res, 'Coin Seller deleted successfully');
});

// ==================== COIN SELLER APPLICATION METHODS ====================

/**
 * USER: Submit Coin Seller Application
 * POST /api/coin-sellers/apply
 */
export const submitCoinSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?._id || (req as any).user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const { phone, whatsapp, country, monthlyCapacity, experience } = req.body;

  // Validate required fields
  if (!phone || String(phone).trim().length < 6) {
    return responses.badRequest(res, 'Valid contact phone number is required');
  }

  // Get user details
  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  // Check if user is agency owner
  const agency = await Agency.findOne({
    $or: [{ ownerId: userId }, { ownerUserId: String(user.userId || '') }],
    status: 'approved',
  });
  if (!agency) {
    return responses.forbidden(res, 'You must be an approved agency owner to apply as a coin seller');
  }

  // Check for existing pending or approved application
  const existingApplication = await CoinSellerApplication.findOne({
    userId,
    status: { $in: ['pending', 'under_review', 'approved'] },
  });

  if (existingApplication) {
    return responses.badRequest(
      res,
      `You already have a ${existingApplication.status} application. Please wait for admin review.`
    );
  }

  // Clear any previous rejected application so the user has a fresh application cycle
  await CoinSellerApplication.deleteMany({ userId, status: 'rejected' });

  // Create new application
  const application = new CoinSellerApplication({
    userId,
    userNumericId: user.userId ? String(user.userId) : undefined,
    userName: user.fullName || user.username || 'User',
    userEmail: user.email,
    phone: String(phone).trim(),
    whatsapp: whatsapp ? String(whatsapp).trim() : String(phone).trim(),
    country: country ? String(country).trim() : (user.country || 'Bangladesh'),
    agencyId: agency._id,
    agencyCode: agency.agencyCode,
    agencyName: agency.agencyName,
    monthlyCapacity: monthlyCapacity || 'Standard',
    experience: experience || 'Official Partner',
    status: 'pending',
  });

  await application.save();

  // Update user's coin seller status
  await User.findByIdAndUpdate(userId, {
    coinSellerStatus: 'pending',
  });

  return responses.created(res, 'Your coin seller application has been submitted successfully', application);
});

/**
 * USER: Get My Coin Seller Application
 * GET /api/coin-sellers/my-application
 */
export const getMyCoinSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?._id || (req as any).user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  // Coin Seller requires active and approved Agency Owner status
  const approvedAgency = await Agency.findOne({
    $or: [
      { ownerId: userId },
      ...((req as any).user?.userId ? [{ ownerUserId: String((req as any).user.userId) }] : []),
    ],
    status: 'approved',
  });

  if (!approvedAgency) {
    return responses.ok(res, 'User is not an approved agency owner', { application: null });
  }

  const application = await CoinSellerApplication.findOne({
    userId,
    agencyCode: approvedAgency.agencyCode,
  }).sort({ createdAt: -1 });

  if (!application) {
    return responses.ok(res, 'No application found', { application: null });
  }

  return responses.ok(res, 'Application retrieved successfully', { application });
});

/**
 * USER: Get Coin Seller Dashboard (For approved sellers)
 * GET /api/coin-sellers/dashboard
 */
export const getCoinSellerDashboard = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?._id || (req as any).user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const approvedAgency = await Agency.findOne({
    $or: [
      { ownerId: userId },
      ...((req as any).user?.userId ? [{ ownerUserId: String((req as any).user.userId) }] : []),
    ],
    status: 'approved',
  });

  if (!approvedAgency) {
    return responses.forbidden(res, 'You must be an approved agency owner to access coin seller dashboard');
  }

  // Check if user has approved application
  const application = await CoinSellerApplication.findOne({
    userId,
    agencyCode: approvedAgency.agencyCode,
    status: 'approved',
  });

  if (!application) {
    return responses.forbidden(res, 'You must have an approved coin seller application to access dashboard');
  }

  // Get coin seller data if exists
  const seller = await CoinSeller.findOne({ userId });

  // Calculate confirmed buy stats ONLY from approved/completed Recharge records (never pending)
  const recharges = await Recharge.find({
    userId,
    status: { $in: ['completed', 'approved'] },
  });

  let totalBuyCoins = 0;
  let totalBuyAmount = 0;
  for (const r of recharges) {
    totalBuyCoins += r.totalCoins || r.coins || 0;
    totalBuyAmount += r.amount || 0;
  }

  // Fallback: If no recharge records yet, infer buy coins as available + sold
  if (totalBuyCoins === 0 && seller) {
    totalBuyCoins = (seller.coinBalance || 0) + (seller.totalCoinsSold || 0);
  }

  const totalSaleCoins = seller?.totalCoinsSold || 0;
  const totalSaleAmount = seller?.totalRevenue || 0;
  const availableBalance = seller?.coinBalance || 0;
  const currentCoinBalance = totalBuyCoins - totalSaleCoins > 0 ? (totalBuyCoins - totalSaleCoins) : availableBalance;

  const setting = await Setting.findOne().lean();
  const coinSaleRate = Number(setting?.coinSellerUserSaleRate ?? 0.10);

  // Calculate stats and profile info
  const dashboardData = {
    merchantId: seller?.merchantId || seller?.code || application.agencyCode || 'SELLER',
    merchantName: seller?.merchantName || application.agencyName || 'Official Reseller',
    ownerName: seller?.ownerName || application.userName || 'Agency Owner',
    phone: seller?.phone || application.phone || '',
    whatsapp: seller?.whatsapp || application.whatsapp || '',
    totalSales: totalSaleCoins,
    totalSaleCoins,
    totalSaleAmount,
    totalBuyCoins,
    totalBuyAmount,
    currentCoinBalance,
    totalCommission: totalSaleAmount * 0.05,
    availableBalance,
    todaySales: 0,
    monthlySales: totalSaleCoins,
    commissionRate: seller?.discountRate || 5,
    coinSaleRate,
    dailyLimit: seller?.dailyLimit || 2000000,
    status: seller?.status || 'active',
  };

  return responses.ok(res, 'Dashboard data retrieved successfully', dashboardData);
});

/**
 * ADMIN: Get All Coin Seller Applications
 * GET /api/coin-sellers/applications
 */
export const getCoinSellerApplications = asyncHandler(async (req: Request, res: Response) => {
  const { search, status, page = '1', limit = '50' } = req.query;

  const query: Record<string, any> = {};

  if (status && status !== 'all') {
    query.status = status;
  }

  if (search) {
    const searchRegex = new RegExp(String(search).trim(), 'i');
    query.$or = [
      { userName: searchRegex },
      { userEmail: searchRegex },
      { phone: searchRegex },
      { agencyName: searchRegex },
      { agencyCode: searchRegex },
      { userNumericId: searchRegex },
    ];
  }

  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [applications, total, totalAll, pendingCount, underReviewCount, approvedCount, rejectedCount] =
    await Promise.all([
      CoinSellerApplication.find(query)
        .populate('userId', 'userId username fullName email phone')
        .populate('agencyId', 'agencyCode agencyName')
        .populate('reviewedBy', 'username fullName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      CoinSellerApplication.countDocuments(query),
      CoinSellerApplication.countDocuments(),
      CoinSellerApplication.countDocuments({ status: { $in: ['pending', 'under_review'] } }),
      CoinSellerApplication.countDocuments({ status: { $in: ['pending', 'under_review'] } }),
      CoinSellerApplication.countDocuments({ status: 'approved' }),
      CoinSellerApplication.countDocuments({ status: 'rejected' }),
    ]);

  return responses.ok(res, 'Coin seller applications retrieved successfully', {
    applications,
    stats: {
      total: totalAll,
      pending: pendingCount,
      underReview: underReviewCount,
      approved: approvedCount,
      rejected: rejectedCount,
    },
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

/**
 * ADMIN: Get Single Application by ID
 * GET /api/coin-sellers/applications/:id
 */
export const getCoinSellerApplicationById = asyncHandler(async (req: Request, res: Response) => {
  const application = await CoinSellerApplication.findById(req.params.id)
    .populate('userId', 'userId username fullName email phone')
    .populate('agencyId', 'agencyCode agencyName')
    .populate('reviewedBy', 'username fullName');

  if (!application) {
    return responses.notFound(res, 'Application not found');
  }

  return responses.ok(res, 'Application retrieved successfully', application);
});

/**
 * ADMIN: Approve Coin Seller Application
 * POST /api/coin-sellers/applications/:id/approve
 */
export const approveCoinSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  const adminId = (req as any).user?._id || (req as any).user?.id;
  const applicationId = req.params.id;

  const application = await CoinSellerApplication.findById(applicationId).populate('userId');

  if (!application) {
    return responses.notFound(res, 'Application not found');
  }

  if (application.status === 'approved') {
    return responses.badRequest(res, 'Application is already approved');
  }

  // Update application status
  application.status = 'approved';
  application.reviewedBy = adminId;
  application.reviewedAt = new Date();
  application.approvedAt = new Date();

  // Create CoinSeller record
  const merchantId = await generate6DigitMerchantId();

  const coinSeller = new CoinSeller({
    merchantId,
    code: merchantId,
    merchantName: application.agencyName,
    ownerName: application.userName,
    userId: application.userId,
    userNumericId: application.userNumericId,
    email: application.userEmail,
    phone: application.phone,
    whatsapp: application.whatsapp,
    agencyId: application.agencyId,
    agencyCode: application.agencyCode,
    agencyName: application.agencyName,
    isVerified: true,
    paymentMethods: ['bKash', 'Nagad', 'Rocket', 'Bank Transfer'],
    coinBalance: 0,
    totalCoinsSold: 0,
    totalRevenue: 0,
    discountRate: 5.0, // Default 5% commission
    dailyLimit: 2000000,
    rating: 5.0,
    status: 'active',
  });

  await coinSeller.save();

  // Link coin seller to application
  application.coinSellerId = coinSeller._id;
  await application.save();

  // Sync User model
  const appUserId = (application.userId as any)?._id || application.userId;
  await User.findByIdAndUpdate(appUserId, {
    isCoinSeller: true,
    coinSellerStatus: 'approved',
  });

  return responses.ok(res, 'Application approved successfully and coin seller account created', {
    application,
    coinSeller,
  });
});

/**
 * ADMIN: Reject Coin Seller Application
 * POST /api/coin-sellers/applications/:id/reject
 */
export const rejectCoinSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  const adminId = (req as any).user?._id || (req as any).user?.id;
  const applicationId = req.params.id;
  const { reason } = req.body;

  const application = await CoinSellerApplication.findById(applicationId);

  if (!application) {
    return responses.notFound(res, 'Application not found');
  }

  if (application.status === 'approved') {
    return responses.badRequest(res, 'Cannot reject an already approved application');
  }

  application.status = 'rejected';
  application.rejectionReason = reason || 'Application does not meet requirements';
  application.reviewedBy = adminId;
  application.reviewedAt = new Date();

  await application.save();

  // Sync User model
  const appUserId = (application.userId as any)?._id || application.userId;
  await User.findByIdAndUpdate(appUserId, {
    isCoinSeller: false,
    coinSellerStatus: 'rejected',
  });

  return responses.ok(res, 'Application rejected successfully', application);
});

/**
 * ADMIN: Delete Coin Seller Application
 * DELETE /api/coin-sellers/applications/:id
 */
export const deleteCoinSellerApplication = asyncHandler(async (req: Request, res: Response) => {
  const application = await CoinSellerApplication.findByIdAndDelete(req.params.id);

  if (!application) {
    return responses.notFound(res, 'Application not found');
  }

  return responses.ok(res, 'Application deleted successfully');
});

/**
 * USER: Get Coin Packages for Coin Sellers
 * GET /api/coin-sellers/packages
 */
export const getCoinSellerPackages = asyncHandler(async (_req: Request, res: Response) => {
  const packages = await CoinPlan.find({
    status: 'active',
    userType: { $in: ['coin_seller', 'all'] },
  }).sort({ order: 1, price: 1 });

  return responses.ok(res, 'Coin seller packages retrieved successfully', packages);
});

/**
 * USER: Submit Coin Deposit / Topup Request
 * POST /api/coin-sellers/deposit-request
 */
export const submitCoinSellerDepositRequest = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?._id || (req as any).user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const user = await User.findById(userId);
  if (!user) {
    return responses.notFound(res, 'User not found');
  }

  const {
    packageName,
    coins,
    bonusCoins = 0,
    amount,
    currency = 'USD',
    paymentMethod,
    senderPhone,
    transactionId,
    bankName,
    branchName,
    accountNumber,
  } = req.body;

  if (!packageName || !packageName.trim()) {
    return responses.badRequest(res, 'Package name is required');
  }

  const numCoins = Number(coins);
  if (!numCoins || numCoins < 1) {
    return responses.badRequest(res, 'Valid coins amount is required');
  }

  const numAmount = Number(amount);
  if (numAmount === undefined || isNaN(numAmount) || numAmount < 0) {
    return responses.badRequest(res, 'Valid package price/amount is required');
  }

  if (!paymentMethod || !paymentMethod.trim()) {
    return responses.badRequest(res, 'Payment method is required');
  }

  const validMethods = ['bKash', 'Nagad', 'Rocket', 'Bank Transfer'];
  if (!validMethods.includes(paymentMethod.trim())) {
    return responses.badRequest(res, 'Invalid payment method. Choose bKash, Nagad, Rocket, or Bank Transfer.');
  }

  if (!transactionId || !transactionId.trim()) {
    return responses.badRequest(res, 'Transaction ID / Reference is required');
  }

  const cleanTxnId = transactionId.trim();

  // Check for duplicate transaction ID
  const existingTxn = await Recharge.findOne({ transactionId: cleanTxnId });
  if (existingTxn) {
    return responses.badRequest(res, 'This Transaction ID has already been submitted and is under review or completed.');
  }

  let finalPaymentPhone = '';
  let finalPaymentAccount = '';

  if (['bKash', 'Nagad', 'Rocket'].includes(paymentMethod.trim())) {
    if (!senderPhone || !senderPhone.trim()) {
      return responses.badRequest(res, `Sender ${paymentMethod} phone number is required`);
    }
    finalPaymentPhone = senderPhone.trim();
    finalPaymentAccount = `${paymentMethod.trim()} (${finalPaymentPhone})`;
  } else if (paymentMethod.trim() === 'Bank Transfer') {
    if (!bankName || !bankName.trim() || !accountNumber || !accountNumber.trim()) {
      return responses.badRequest(res, 'Bank Name and Account Number are required for Bank Transfer');
    }
    finalPaymentAccount = `Bank: ${bankName.trim()} | Branch: ${(branchName || 'Main').trim()} | A/C: ${accountNumber.trim()}`;
    finalPaymentPhone = senderPhone?.trim() || user.phone || '';
  }

  const seller = await CoinSeller.findOne({ userId });
  const numBonus = Number(bonusCoins) || 0;
  const totalCoins = numCoins + numBonus;

  const recharge = new Recharge({
    userId: user._id,
    userNumericId: user.userId ? String(user.userId) : '',
    userName: seller?.merchantName || user.fullName || user.username,
    userEmail: user.email || seller?.email || '',
    userPhone: finalPaymentPhone || seller?.phone || user.phone || '',
    userAvatar: user.avatar || '',
    userRole: 'Coin Seller',
    packageName: packageName.trim(),
    coins: numCoins,
    bonusCoins: numBonus,
    totalCoins,
    amount: numAmount,
    currency: (currency || 'USD').trim().toUpperCase(),
    paymentMethod: paymentMethod.trim(),
    transactionId: cleanTxnId,
    paymentPhone: finalPaymentPhone,
    paymentAccount: finalPaymentAccount,
    bankName: bankName?.trim() || '',
    branchName: branchName?.trim() || '',
    accountNumber: accountNumber?.trim() || '',
    status: 'pending',
    adminNote: `Deposit request by Coin Seller ${seller?.merchantName || user.username} (${user.userId || ''})`,
  });

  await recharge.save();

  return responses.created(res, 'Deposit request submitted successfully! Waiting for admin approval.', recharge);
});

/**
 * USER: Lookup recipient user by Numeric ID / Username / ObjectId
 * GET /api/coin-sellers/lookup-user/:id
 */
export const lookupRecipientUser = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const targetIdStr = String(id || '').trim();

  if (!targetIdStr) {
    return responses.badRequest(res, 'User ID is required');
  }

  let user = null;
  if (!isNaN(Number(targetIdStr))) {
    user = await User.findOne({ userId: Number(targetIdStr) }).select('userId username fullName avatar level');
  }
  if (!user && mongoose.Types.ObjectId.isValid(targetIdStr)) {
    user = await User.findById(targetIdStr).select('userId username fullName avatar level');
  }
  if (!user) {
    user = await User.findOne({ username: targetIdStr }).select('userId username fullName avatar level');
  }

  if (!user) {
    return responses.notFound(res, `User with ID "${targetIdStr}" not found`);
  }

  return responses.ok(res, 'User found', {
    userId: user.userId,
    username: user.username,
    fullName: user.fullName || user.username,
    avatar: user.avatar || '',
    level: user.level || 1,
  });
});

/**
 * USER: Record Coin Sale / Transfer to User
 * POST /api/coin-sellers/record-sale
 */
export const recordCoinSale = asyncHandler(async (req: Request, res: Response) => {
  const sellerUserId = (req as any).user?._id || (req as any).user?.id;
  if (!sellerUserId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const {
    userId,
    coinAmount,
    paymentMethod,
    transactionId,
  } = req.body;

  const numCoins = Number(coinAmount);
  if (!numCoins || numCoins <= 0) {
    return responses.badRequest(res, 'Please provide a valid coin amount greater than 0');
  }

  // 1. Verify Coin Seller status and balance
  const seller = await CoinSeller.findOne({ userId: sellerUserId });
  if (!seller) {
    return responses.forbidden(res, 'You are not registered as an active Coin Seller');
  }

  if (seller.status !== 'active') {
    return responses.forbidden(res, `Your Coin Seller account is currently ${seller.status}`);
  }

  const currentBalance = seller.coinBalance || 0;
  if (currentBalance < numCoins) {
    return responses.badRequest(
      res,
      `Insufficient coin stock! You have ${currentBalance.toLocaleString()} Coins available, but requested ${numCoins.toLocaleString()} Coins.`
    );
  }

  // 2. Find recipient User
  let recipientUser = null;
  const targetIdStr = String(userId || '').trim();

  if (!isNaN(Number(targetIdStr))) {
    recipientUser = await User.findOne({ userId: Number(targetIdStr) });
  }
  if (!recipientUser && mongoose.Types.ObjectId.isValid(targetIdStr)) {
    recipientUser = await User.findById(targetIdStr);
  }
  if (!recipientUser) {
    recipientUser = await User.findOne({ username: targetIdStr });
  }

  if (!recipientUser) {
    return responses.notFound(res, `Recipient User not found with ID: ${targetIdStr}`);
  }

  if (String(recipientUser._id) === String(sellerUserId)) {
    return responses.badRequest(res, 'You cannot transfer coins to your own account');
  }

  // 3. Atomically deduct from Coin Seller balance (prevents concurrent double-spend)
  const setting = await Setting.findOne().lean();
  const effectiveRate = Number(setting?.coinSellerUserSaleRate ?? 0.10);
  const saleRevenue = Math.round(numCoins * effectiveRate * 100) / 100;

  const updatedSeller = await CoinSeller.findOneAndUpdate(
    { _id: seller._id, status: 'active', coinBalance: { $gte: numCoins } },
    {
      $inc: {
        coinBalance: -numCoins,
        totalCoinsSold: numCoins,
        totalRevenue: saleRevenue,
      },
    },
    { new: true }
  );

  if (!updatedSeller) {
    return responses.badRequest(
      res,
      `Insufficient coin stock! Unable to transfer ${numCoins.toLocaleString()} Coins.`
    );
  }

  const updatedRecipient = await User.findByIdAndUpdate(
    recipientUser._id,
    { $inc: { coins: numCoins } },
    { new: true }
  );

  // 4. Record permanent CoinSellerSale history record
  const saleRecord = new CoinSellerSale({
    sellerUserId,
    sellerMerchantId: updatedSeller.merchantId,
    recipientUserId: recipientUser._id,
    recipientNumericId: recipientUser.userId ? String(recipientUser.userId) : '',
    recipientName: recipientUser.fullName || recipientUser.username,
    recipientAvatar: recipientUser.avatar || '',
    coinAmount: numCoins,
    sellPrice: saleRevenue,
    paymentMethod: paymentMethod || 'bKash',
    transactionId: transactionId || `TXN-SALE-${Date.now()}`,
  });
  await saleRecord.save();

  return responses.ok(res, `Successfully transferred ${numCoins.toLocaleString()} coins to ${recipientUser.fullName || recipientUser.username} (${recipientUser.userId})!`, {
    recipient: {
      userId: recipientUser.userId,
      username: recipientUser.username,
      fullName: recipientUser.fullName || recipientUser.username,
      avatar: recipientUser.avatar,
      newCoinsBalance: updatedRecipient?.coins ?? ((recipientUser.coins || 0) + numCoins),
    },
    sellerRemainingBalance: updatedSeller.coinBalance,
    totalCoinsSold: updatedSeller.totalCoinsSold,
    transferredAmount: numCoins,
    paymentMethod: paymentMethod || 'Direct Cash',
    transactionId: transactionId || `TXN-SALE-${Date.now()}`,
    saleRecord,
  });
});

/**
 * USER: Get Selling History (sales to users)
 * GET /api/coin-sellers/sales-history
 */
export const getSellingHistory = asyncHandler(async (req: Request, res: Response) => {
  const sellerUserId = (req as any).user?._id || (req as any).user?.id;
  if (!sellerUserId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const { page = '1', limit = '50' } = req.query;
  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [sales, total] = await Promise.all([
    CoinSellerSale.find({ sellerUserId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    CoinSellerSale.countDocuments({ sellerUserId }),
  ]);

  return responses.ok(res, 'Selling history retrieved successfully', {
    sales,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

/**
 * USER: Get Buying History (stock purchases/deposits)
 * GET /api/coin-sellers/buying-history
 */
export const getBuyingHistory = asyncHandler(async (req: Request, res: Response) => {
  const userId = (req as any).user?._id || (req as any).user?.id;
  if (!userId) {
    return responses.unauthorized(res, 'User not authenticated');
  }

  const { page = '1', limit = '50' } = req.query;
  const pageNum = parseInt(page as string, 10) || 1;
  const limitNum = parseInt(limit as string, 10) || 50;
  const skip = (pageNum - 1) * limitNum;

  const [recharges, total] = await Promise.all([
    Recharge.find({ userId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Recharge.countDocuments({ userId }),
  ]);

  return responses.ok(res, 'Buying history retrieved successfully', {
    purchases: recharges,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

/**
 * PUBLIC: Get Approved / Active Coin Sellers Directory
 * GET /api/coin-sellers/public
 */
export const getPublicCoinSellers = asyncHandler(async (_req: Request, res: Response) => {
  const sellers = await CoinSeller.find({ status: 'active' })
    .select('merchantId merchantName ownerName phone whatsapp country rating status')
    .sort({ createdAt: -1 })
    .lean();

  const formatted = sellers.map((s: any) => ({
    id: s._id?.toString(),
    merchantId: s.merchantId || '',
    name: s.merchantName || s.ownerName || 'Official Seller',
    ownerName: s.ownerName || '',
    phone: s.phone || '',
    whatsapp: s.whatsapp || s.phone || '',
    country: s.country || 'Bangladesh',
    rating: s.rating || 4.9,
  }));

  return responses.ok(res, 'Active coin sellers retrieved', formatted);
});
