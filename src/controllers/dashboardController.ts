import { Request, Response } from 'express';
import { User } from '../models/User';
import { Room } from '../models/Room';
import { Recharge } from '../models/Recharge';
import { Withdrawal } from '../models/Withdrawal';
import { Gift } from '../models/Gift';
import { VipMember } from '../models/VipMember';
import { Agency } from '../models/Agency';
import { CoinSeller } from '../models/CoinSeller';
import { SupportTicket } from '../models/SupportTicket';
import { Report } from '../models/Report';

export const getDashboardOverview = async (_req: Request, res: Response, includeAnalytics = true): Promise<void> => {
  try {
    // 1. Total counts in parallel
    const [
      totalUsers,
      activeUsers,
      totalRooms,
      liveRooms,
      totalGifts,
      vipMembersCount,
      agenciesCount,
      coinSellersCount,
      pendingWithdrawalsCount,
      pendingRechargesCount,
      openTicketsCount,
      pendingReportsCount,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ status: 'active' }),
      Room.countDocuments(),
      Room.countDocuments({ status: 'live' }),
      Gift.countDocuments({ status: 'active' }),
      VipMember.countDocuments({ status: 'active' }),
      Agency.countDocuments({ status: 'active' }),
      CoinSeller.countDocuments({ status: 'active' }),
      Withdrawal.countDocuments({ status: 'pending' }),
      Recharge.countDocuments({ status: 'pending' }),
      SupportTicket.countDocuments({ status: 'open' }),
      Report.countDocuments({ status: 'pending' }),
    ]);

    // 2. Revenue & Payout Aggregations
    const [revenueAgg, withdrawalAgg] = await Promise.all([
      Recharge.aggregate([
        { $match: { status: 'completed' } },
        { $group: { _id: null, totalRevenue: { $sum: '$amount' }, totalCoins: { $sum: '$totalCoins' } } },
      ]),
      Withdrawal.aggregate([
        { $match: { status: 'accepted' } },
        { $group: { _id: null, totalWithdrawn: { $sum: '$amount' }, totalDiamonds: { $sum: '$diamonds' } } },
      ]),
    ]);

    const totalRevenue = revenueAgg.length > 0 ? revenueAgg[0].totalRevenue : 0;
    const totalCoinsDistributed = revenueAgg.length > 0 ? revenueAgg[0].totalCoins : 0;
    const totalWithdrawn = withdrawalAgg.length > 0 ? withdrawalAgg[0].totalWithdrawn : 0;

    // 3. 7-Day Revenue & Payout Trend
    const now = new Date();
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(now.getDate() - 6);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const [dailyRecharges, dailyWithdrawals] = await Promise.all([
      Recharge.aggregate([
        {
          $match: {
            status: 'completed',
            createdAt: { $gte: sevenDaysAgo },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            amount: { $sum: '$amount' },
            coins: { $sum: '$totalCoins' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Withdrawal.aggregate([
        {
          $match: {
            status: 'accepted',
            createdAt: { $gte: sevenDaysAgo },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            amount: { $sum: '$amount' },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    // Format 7 days trend
    const trendMap: Record<string, { date: string; label: string; recharge: number; withdrawal: number }> = {};
    for (let i = 0; i < 7; i++) {
      const d = new Date(sevenDaysAgo);
      d.setDate(d.getDate() + i);
      const dateKey = d.toISOString().split('T')[0];
      const label = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      trendMap[dateKey] = { date: dateKey, label, recharge: 0, withdrawal: 0 };
    }

    dailyRecharges.forEach((r) => {
      if (trendMap[r._id]) trendMap[r._id].recharge = r.amount;
    });
    dailyWithdrawals.forEach((w) => {
      if (trendMap[w._id]) trendMap[w._id].withdrawal = w.amount;
    });

    const revenueTrend = Object.values(trendMap);

    // 4. Payment Methods breakdown
    const paymentMethodStats = await Recharge.aggregate([
      { $match: { status: 'completed' } },
      { $group: { _id: '$paymentMethod', totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { totalAmount: -1 } },
      { $limit: 5 },
    ]);

    // 5. Room Categories breakdown
    const roomCategories = await Room.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);

    // 6. Recent 5 Recharges
    const recentRecharges = await Recharge.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .select('userName userRole packageName amount currency paymentMethod status transactionId createdAt');

    // 7. Recent 5 Withdrawals
    const recentWithdrawals = await Withdrawal.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .select('userName userRole amount currency paymentMethod status createdAt');

    // 8. Top Active Rooms
    const topLiveRooms = await Room.find({ status: 'live' })
      .sort({ onlineUsers: -1, createdAt: -1 })
      .limit(4)
      .select('title category onlineUsers hostInfo cover status');

    // Fallback if no live rooms, grab recent rooms
    const activeRooms = topLiveRooms.length > 0 ? topLiveRooms : await Room.find().sort({ createdAt: -1 }).limit(4).select('title category onlineUsers hostInfo cover status');

    res.json({
      success: true,
      data: {
        kpi: {
          totalUsers,
          activeUsers,
          totalRooms,
          liveRooms,
          totalRevenue: includeAnalytics ? totalRevenue : 0,
          totalWithdrawn: includeAnalytics ? totalWithdrawn : 0,
          totalCoinsDistributed: includeAnalytics ? totalCoinsDistributed : 0,
          totalGifts,
          vipMembersCount,
          agenciesCount,
          coinSellersCount,
          pendingWithdrawalsCount: includeAnalytics ? pendingWithdrawalsCount : 0,
          pendingRechargesCount: includeAnalytics ? pendingRechargesCount : 0,
          openTicketsCount,
          pendingReportsCount,
        },
        revenueTrend: includeAnalytics ? revenueTrend : [],
        paymentMethodStats: includeAnalytics ? paymentMethodStats : [],
        roomCategories: roomCategories.length > 0 ? roomCategories : [
          { _id: 'Live Chat', count: 12 },
          { _id: 'Music', count: 8 },
          { _id: 'Gaming', count: 5 },
          { _id: 'Party', count: 4 },
        ],
        recentRecharges: includeAnalytics ? recentRecharges : [],
        recentWithdrawals: includeAnalytics ? recentWithdrawals : [],
        activeRooms,
      },
    });
  } catch (error: any) {
    console.error('Error fetching dashboard overview:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch dashboard data',
      error: error.message,
    });
  }
};

