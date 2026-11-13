import { Request, Response } from 'express';
import { User } from '../models/User';
import { WalletTransaction } from '../models/WalletTransaction';
import { VipMember } from '../models/VipMember';
import { Room } from '../models/Room';
import mongoose from 'mongoose';

// Get User Dashboard Overview
export const getDashboardOverview = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized - User ID not found',
      });
    }

    const user = await User.findById(userId).select(
      'fullName username avatar coins level vipStatus followers following'
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Get VIP status
    const vipStatus = await VipMember.findOne({
      userId,
      status: 'active',
    });

    // Get total earnings (last 7 days)
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const earnings = await WalletTransaction.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          transactionType: 'earning',
          status: 'completed',
          createdAt: { $gte: sevenDaysAgo },
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
        },
      },
    ]);

    // Get recent gifts (last 5)
    const recentGifts = await WalletTransaction.find({
      userId,
      transactionType: 'gift_receive',
      status: 'completed',
    })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('title amount metadata createdAt');

    // Get recent activity
    const recentActivity = await WalletTransaction.find({
      userId,
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .select('transactionType title amount createdAt');

    // Get rank (basic ranking calculation)
    const userRank = await User.countDocuments({
      coins: { $gt: user.coins },
    });

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: user._id,
          name: user.fullName,
          username: user.username,
          avatar: user.avatar,
          level: user.level,
          followers: user.followers || 0,
          following: user.following || 0,
        },
        stats: {
          walletBalance: user.coins,
          vipStatus: vipStatus?.packageName || 'None',
          vipExpiry: vipStatus?.expiryDate || null,
          currentRank: userRank + 1,
          currentLevel: user.level,
        },
        earnings: {
          last7Days: earnings[0]?.total || 0,
          totalEarnings: 0, // Would need to calculate from all time
        },
        recentGifts: recentGifts.map((gift) => ({
          amount: gift.amount,
          title: gift.title,
          from: gift.metadata?.fromUserName || 'Unknown',
          date: gift.createdAt,
        })),
        recentActivity: recentActivity.map((activity) => ({
          type: activity.transactionType,
          title: activity.title,
          amount: activity.amount,
          date: activity.createdAt,
        })),
      },
    });
  } catch (error: any) {
    console.error('Dashboard Overview Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard overview',
      error: error.message,
    });
  }
};

// Get Wallet Balance
export const getWalletBalance = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const user = await User.findById(userId).select('coins beans');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        coins: user.coins || 0,
        beans: user.beans || 0,
        bonus: 0,
        tickets: 0,
      },
    });
  } catch (error: any) {
    console.error('Get Wallet Balance Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch wallet balance',
      error: error.message,
    });
  }
};

// Get Wallet Transaction History
export const getTransactionHistory = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { page = 1, pageSize = 20, type = 'all', status = 'completed' } = req.query;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const pageSizeNum = Math.max(1, Math.min(100, parseInt(pageSize as string) || 20));
    const skip = (pageNum - 1) * pageSizeNum;

    const filter: any = {
      userId: new mongoose.Types.ObjectId(userId),
    };

    if (type !== 'all') {
      filter.transactionType = type;
    }

    if (status !== 'all') {
      filter.status = status;
    }

    const transactions = await WalletTransaction.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSizeNum)
      .select('transactionType title amount status walletType balanceAfter createdAt');

    const total = await WalletTransaction.countDocuments(filter);

    return res.status(200).json({
      success: true,
      data: transactions,
      pagination: {
        total,
        page: pageNum,
        pageSize: pageSizeNum,
        pages: Math.ceil(total / pageSizeNum),
      },
    });
  } catch (error: any) {
    console.error('Transaction History Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch transaction history',
      error: error.message,
    });
  }
};

// Get Earnings Breakdown
export const getEarningsBreakdown = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { period = '30d' } = req.query;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    let startDate = new Date();
    if (period === '7d') {
      startDate.setDate(startDate.getDate() - 7);
    } else if (period === '30d') {
      startDate.setDate(startDate.getDate() - 30);
    } else if (period === '90d') {
      startDate.setDate(startDate.getDate() - 90);
    } else if (period === '365d') {
      startDate.setFullYear(startDate.getFullYear() - 1);
    }

    const earningsData = await WalletTransaction.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          status: 'completed',
          createdAt: { $gte: startDate },
          transactionType: { $in: ['gift_receive', 'earning', 'bonus'] },
        },
      },
      {
        $group: {
          _id: '$transactionType',
          total: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]);

    // Calculate daily breakdown for chart
    const dailyEarnings = await WalletTransaction.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          status: 'completed',
          createdAt: { $gte: startDate },
          transactionType: { $in: ['gift_receive', 'earning', 'bonus'] },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
          },
          total: { $sum: '$amount' },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const sources: any = {
      gifts: 0,
      bonuses: 0,
      other: 0,
    };

    earningsData.forEach((item) => {
      if (item._id === 'gift_receive') sources.gifts = item.total;
      else if (item._id === 'bonus') sources.bonuses = item.total;
      else sources.other = item.total;
    });

    const totalEarnings = (Object.values(sources) as number[]).reduce((a: number, b: number) => a + b, 0);

    return res.status(200).json({
      success: true,
      data: {
        period,
        totalEarnings,
        sources: {
          gifts: { amount: sources.gifts, percentage: ((sources.gifts / (totalEarnings || 1)) * 100).toFixed(2) },
          bonuses: { amount: sources.bonuses, percentage: ((sources.bonuses / (totalEarnings || 1)) * 100).toFixed(2) },
          other: { amount: sources.other, percentage: ((sources.other / (totalEarnings || 1)) * 100).toFixed(2) },
        },
        dailyBreakdown: dailyEarnings,
      },
    });
  } catch (error: any) {
    console.error('Earnings Breakdown Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch earnings breakdown',
      error: error.message,
    });
  }
};

// Get User Live Rooms
export const getUserRooms = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { page = 1, pageSize = 20, status = 'all' } = req.query;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const pageSizeNum = Math.max(1, Math.min(100, parseInt(pageSize as string) || 20));
    const skip = (pageNum - 1) * pageSizeNum;

    const filter: any = {
      host: new mongoose.Types.ObjectId(userId),
    };

    if (status !== 'all') {
      filter.status = status;
    }

    const rooms = await Room.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSizeNum)
      .select('roomId title category isLive viewerCount settings createdAt');

    const total = await Room.countDocuments(filter);

    return res.status(200).json({
      success: true,
      data: rooms,
      pagination: {
        total,
        page: pageNum,
        pageSize: pageSizeNum,
        pages: Math.ceil(total / pageSizeNum),
      },
    });
  } catch (error: any) {
    console.error('User Rooms Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch user rooms',
      error: error.message,
    });
  }
};

// Get User VIP Status
export const getVipStatus = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const vipMember = await VipMember.findOne({
      userId,
      status: 'active',
    });

    if (!vipMember) {
      return res.status(200).json({
        success: true,
        data: {
          isVip: false,
          currentTier: 'none',
          expiryDate: null,
          benefits: [],
        },
      });
    }

    const daysRemaining = Math.ceil(
      (vipMember.expiryDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );

    return res.status(200).json({
      success: true,
      data: {
        isVip: true,
        currentTier: vipMember.packageName,
        startDate: vipMember.startDate,
        expiryDate: vipMember.expiryDate,
        daysRemaining: Math.max(0, daysRemaining),
        pricePaid: vipMember.pricePaid,
        benefits: {
          earningBonus: 20,
          badgeIcon: true,
          roomAdvertisement: true,
          prioritySupport: true,
          exclusiveEvents: true,
          customThemes: true,
        },
      },
    });
  } catch (error: any) {
    console.error('VIP Status Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch VIP status',
      error: error.message,
    });
  }
};

// Get User Ranking
export const getUserRanking = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { category = 'earnings', period = 'weekly' } = req.query;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const user = await User.findById(userId).select('coins');

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const userRank = await User.countDocuments({
      coins: { $gt: user.coins },
    });

    // Get top users
    const topUsers = await User.find()
      .sort({ coins: -1 })
      .limit(50)
      .select('username avatar level coins')
      .exec();

    return res.status(200).json({
      success: true,
      data: {
        category,
        period,
        myRank: userRank + 1,
        myPoints: user.coins,
        top50: topUsers.map((u, index) => ({
          rank: index + 1,
          username: u.username,
          avatar: u.avatar,
          level: u.level,
          points: u.coins,
        })),
      },
    });
  } catch (error: any) {
    console.error('User Ranking Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch user ranking',
      error: error.message,
    });
  }
};

// Get User Profile
export const getUserProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        id: user._id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        coverImage: user.coverImage,
        bio: user.bio,
        gender: user.gender,
        country: user.country,
        dateOfBirth: user.dateOfBirth,
        level: user.level,
        followers: user.followers,
        following: user.following,
        joinedDate: user.joinedDate,
        isVerified: user.isVerifiedHost,
        verificationStatus: user.verificationStatus,
      },
    });
  } catch (error: any) {
    console.error('Get User Profile Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch user profile',
      error: error.message,
    });
  }
};

// Update User Profile
export const updateUserProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { fullName, bio, phone, gender, country, dateOfBirth } = req.body;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized',
      });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      {
        fullName,
        bio,
        phone,
        gender,
        country,
        dateOfBirth,
      },
      { new: true, runValidators: true }
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: user,
    });
  } catch (error: any) {
    console.error('Update Profile Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update profile',
      error: error.message,
    });
  }
};
