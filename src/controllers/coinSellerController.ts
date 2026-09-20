import { Request, Response } from 'express';
import { CoinSeller } from '../models/CoinSeller';
import { Agency } from '../models/Agency';
import { responses } from '../utils/response';
import { asyncHandler } from '../middleware/errorHandler';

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
    coinBalance: Number(coinBalance) || 0,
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
  if (!numAmount || numAmount <= 0) {
    return responses.badRequest(res, 'Please provide a valid coin amount greater than 0');
  }

  const seller = await CoinSeller.findById(id);
  if (!seller) {
    return responses.notFound(res, 'Coin Seller not found');
  }

  seller.coinBalance = (seller.coinBalance || 0) + numAmount;
  await seller.save();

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

  const seller = await CoinSeller.findByIdAndUpdate(req.params.id, req.body, { new: true });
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
