import { Request, Response } from 'express';
import { Recharge } from '../models/Recharge';

export const getAllRecharges = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      status = 'all',
      startDate,
      endDate,
      search,
      paymentMethod,
      sort = 'newest',
    } = req.query;

    const filter: any = {};

    if (status && status !== 'all') {
      if (status === 'failed') {
        filter.status = { $in: ['failed', 'refunded'] };
      } else {
        filter.status = status;
      }
    }

    if (paymentMethod && paymentMethod !== 'all') {
      filter.paymentMethod = paymentMethod;
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) {
        const start = new Date(startDate as string);
        start.setHours(0, 0, 0, 0);
        filter.createdAt.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate as string);
        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    if (search && (search as string).trim()) {
      const searchRegex = new RegExp((search as string).trim(), 'i');
      filter.$or = [
        { userName: searchRegex },
        { userEmail: searchRegex },
        { userPhone: searchRegex },
        { transactionId: searchRegex },
        { gatewayTransactionId: searchRegex },
        { packageName: searchRegex },
        { paymentMethod: searchRegex },
      ];
    }

    let sortOption: any = { createdAt: -1 };
    if (sort === 'oldest') sortOption = { createdAt: 1 };
    if (sort === 'amount_desc') sortOption = { amount: -1 };
    if (sort === 'amount_asc') sortOption = { amount: 1 };

    let recharges = await Recharge.find(filter).sort(sortOption);

    if (recharges.length === 0 && Object.keys(filter).length === 0) {
      const count = await Recharge.countDocuments();
      if (count === 0) {
        const DEFAULT_RECHARGES = [
          {
            userName: 'Alex Chost',
            userEmail: 'alex.chost@gmail.com',
            userPhone: '+14155552671',
            userRole: 'User',
            packageName: 'Premium Pack',
            coins: 1000,
            bonusCoins: 200,
            totalCoins: 1200,
            amount: 9.99,
            currency: 'USD',
            paymentMethod: 'Credit Card (Stripe)',
            transactionId: 'TXN-STRIPE-8829104',
            gatewayTransactionId: 'ch_3M42918829104',
            status: 'completed',
            processedAt: new Date('2026-09-19T20:15:00Z'),
            processedBy: 'Stripe Webhook',
            createdAt: new Date('2026-09-19T20:14:00Z'),
          },
          {
            userName: 'Mishti Vibes',
            userEmail: 'mishti.fan@gmail.com',
            userPhone: '+8801712345678',
            userRole: 'Host',
            packageName: 'Standard Viewer Bundle',
            coins: 500,
            bonusCoins: 75,
            totalCoins: 575,
            amount: 4.99,
            currency: 'USD',
            paymentMethod: 'bKash',
            transactionId: 'BKASH-TOP-9928172',
            gatewayTransactionId: 'TRX9928172B',
            paymentPhone: '01712345678',
            status: 'completed',
            processedAt: new Date('2026-09-19T17:30:00Z'),
            processedBy: 'bKash Gateway',
            createdAt: new Date('2026-09-19T17:29:00Z'),
          },
          {
            userName: 'GiftKing BD',
            userEmail: 'giftking@winlive.tv',
            userPhone: '+8801811223344',
            userRole: 'Coin Seller',
            packageName: 'Merchant Gold Mega Reseller',
            coins: 70000,
            bonusCoins: 25000,
            totalCoins: 95000,
            amount: 499.99,
            currency: 'USD',
            paymentMethod: 'Binance USDT (TRC20)',
            transactionId: 'TXN-USDT-900281928',
            gatewayTransactionId: '0x8892189283719283719283',
            status: 'pending',
            adminNote: 'Waiting for blockchain network 12 confirmations',
            createdAt: new Date('2026-09-20T02:00:00Z'),
          },
          {
            userName: 'Queen Maya',
            userEmail: 'queen.maya@gmail.com',
            userPhone: '+919876543210',
            userRole: 'Host',
            packageName: 'Host Daily Booster',
            coins: 1600,
            bonusCoins: 300,
            totalCoins: 1900,
            amount: 14.99,
            currency: 'USD',
            paymentMethod: 'UPI',
            transactionId: 'UPI-TXN-77281920',
            gatewayTransactionId: 'UPI-GATEWAY-9921',
            status: 'completed',
            processedAt: new Date('2026-09-18T15:45:00Z'),
            createdAt: new Date('2026-09-18T15:44:00Z'),
          },
          {
            userName: 'Global Talent Agency',
            userEmail: 'finance@globalagency.com',
            userPhone: '+971501234567',
            userRole: 'Agency',
            packageName: 'Agency Grand Master Bundle',
            coins: 40000,
            bonusCoins: 12000,
            totalCoins: 52000,
            amount: 299.99,
            currency: 'USD',
            paymentMethod: 'Bank Wire Transfer',
            transactionId: 'WIRE-20260918-0019',
            status: 'completed',
            adminNote: 'Verified bank swift credit',
            processedAt: new Date('2026-09-18T12:00:00Z'),
            processedBy: 'Super Admin',
            createdAt: new Date('2026-09-18T09:30:00Z'),
          },
          {
            userName: 'Silent Streamer',
            userEmail: 'silent.stream@gmail.com',
            userPhone: '+8801999887766',
            userRole: 'Host',
            packageName: 'Starter Coin Pack',
            coins: 100,
            bonusCoins: 10,
            totalCoins: 110,
            amount: 0.99,
            currency: 'USD',
            paymentMethod: 'Nagad',
            transactionId: 'NAGAD-TOP-662819',
            paymentPhone: '01999887766',
            status: 'completed',
            processedAt: new Date('2026-09-17T11:20:00Z'),
            createdAt: new Date('2026-09-17T11:19:00Z'),
          },
          {
            userName: 'Unknown Payer',
            userEmail: 'cardfail@test.com',
            userPhone: '+19990001111',
            userRole: 'User',
            packageName: 'Diamond VIP User Bundle',
            coins: 3200,
            bonusCoins: 800,
            totalCoins: 4000,
            amount: 29.99,
            currency: 'USD',
            paymentMethod: 'Credit Card',
            transactionId: 'TXN-FAIL-3391028',
            status: 'failed',
            failureReason: 'Card issuer declined transaction / Insufficient funds',
            processedAt: new Date('2026-09-16T19:00:00Z'),
            createdAt: new Date('2026-09-16T18:59:00Z'),
          },
          {
            userName: 'BD Talent Manager',
            userEmail: 'bdmanager@winlive.tv',
            userPhone: '+8801600112233',
            userRole: 'BD',
            packageName: 'BD Operations Growth Pack',
            coins: 9500,
            bonusCoins: 2200,
            totalCoins: 11700,
            amount: 79.99,
            currency: 'USD',
            paymentMethod: 'Google Pay',
            transactionId: 'GPAY-TOP-11029384',
            status: 'completed',
            processedAt: new Date('2026-09-15T14:10:00Z'),
            createdAt: new Date('2026-09-15T14:09:00Z'),
          },
          {
            userName: 'Pending Merchant User',
            userEmail: 'merchant.pending@gmail.com',
            userPhone: '+8801777000111',
            userRole: 'Coin Seller',
            packageName: 'Merchant Silver Pack',
            coins: 26000,
            bonusCoins: 7500,
            totalCoins: 33500,
            amount: 199.99,
            currency: 'USD',
            paymentMethod: 'Manual Bank Deposit',
            transactionId: 'MANUAL-DEP-991823',
            status: 'pending',
            adminNote: 'User uploaded bank deposit slip #DEP-991823',
            createdAt: new Date('2026-09-20T03:00:00Z'),
          },
        ];
        await Recharge.insertMany(DEFAULT_RECHARGES);
        recharges = await Recharge.find(filter).sort(sortOption);
      }
    }

    res.json({
      success: true,
      total: recharges.length,
      data: recharges,
    });
  } catch (error: any) {
    console.error('Error fetching recharges:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch recharge transactions',
      error: error.message,
    });
  }
};

export const getRechargeStats = async (_req: Request, res: Response): Promise<void> => {
  try {
    const totalRecharges = await Recharge.countDocuments();
    const completedRecharges = await Recharge.countDocuments({ status: 'completed' });
    const pendingRecharges = await Recharge.countDocuments({ status: 'pending' });
    const failedRecharges = await Recharge.countDocuments({
      status: { $in: ['failed', 'refunded'] },
    });

    const amountAgg = await Recharge.aggregate([
      {
        $group: {
          _id: '$status',
          totalAmount: { $sum: '$amount' },
          totalCoins: { $sum: '$totalCoins' },
          count: { $sum: 1 },
        },
      },
    ]);

    let totalRevenue = 0;
    let pendingRevenue = 0;
    let totalCoinsDistributed = 0;

    amountAgg.forEach((item) => {
      if (item._id === 'completed') {
        totalRevenue = item.totalAmount;
        totalCoinsDistributed = item.totalCoins;
      }
      if (item._id === 'pending') {
        pendingRevenue = item.totalAmount;
      }
    });

    res.json({
      success: true,
      data: {
        totalRecharges,
        completedRecharges,
        pendingRecharges,
        failedRecharges,
        totalRevenue,
        pendingRevenue,
        totalCoinsDistributed,
        breakdown: amountAgg,
      },
    });
  } catch (error: any) {
    console.error('Error fetching recharge stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch statistics',
      error: error.message,
    });
  }
};

export const getRechargeById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const recharge = await Recharge.findById(id);

    if (!recharge) {
      res.status(404).json({ success: false, message: 'Recharge transaction not found' });
      return;
    }

    res.json({ success: true, data: recharge });
  } catch (error: any) {
    console.error('Error fetching recharge by ID:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch recharge details',
      error: error.message,
    });
  }
};

export const completeRecharge = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { gatewayTransactionId, adminNote, processedBy } = req.body;

    const recharge = await Recharge.findById(id);
    if (!recharge) {
      res.status(404).json({ success: false, message: 'Recharge transaction not found' });
      return;
    }

    recharge.status = 'completed';
    if (gatewayTransactionId) recharge.gatewayTransactionId = gatewayTransactionId.trim();
    recharge.adminNote = adminNote?.trim() || 'Manual TopUp approved and coins credited to user account.';
    recharge.processedAt = new Date();
    if (processedBy) recharge.processedBy = processedBy;

    await recharge.save();

    res.json({
      success: true,
      message: 'Recharge transaction approved and completed',
      data: recharge,
    });
  } catch (error: any) {
    console.error('Error approving recharge:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to approve recharge',
      error: error.message,
    });
  }
};

export const cancelRecharge = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { failureReason, adminNote, processedBy } = req.body;

    const recharge = await Recharge.findById(id);
    if (!recharge) {
      res.status(404).json({ success: false, message: 'Recharge transaction not found' });
      return;
    }

    recharge.status = 'failed';
    recharge.failureReason = failureReason?.trim() || 'Payment failed or transaction cancelled by admin';
    if (adminNote) recharge.adminNote = adminNote.trim();
    recharge.processedAt = new Date();
    if (processedBy) recharge.processedBy = processedBy;

    await recharge.save();

    res.json({
      success: true,
      message: 'Recharge transaction cancelled',
      data: recharge,
    });
  } catch (error: any) {
    console.error('Error cancelling recharge:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel recharge',
      error: error.message,
    });
  }
};

export const createRecharge = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      userName,
      userEmail,
      userPhone,
      userAvatar,
      userRole = 'User',
      packageName,
      coins,
      bonusCoins = 0,
      amount,
      currency = 'USD',
      paymentMethod,
      transactionId,
      gatewayTransactionId,
      paymentPhone,
      paymentAccount,
      status = 'completed',
      adminNote,
    } = req.body;

    if (!userName || !userName.trim()) {
      res.status(400).json({ success: false, message: 'User name is required' });
      return;
    }
    if (!packageName || !packageName.trim()) {
      res.status(400).json({ success: false, message: 'Package name is required' });
      return;
    }
    if (!coins || Number(coins) < 1) {
      res.status(400).json({ success: false, message: 'Valid coins count is required' });
      return;
    }
    if (amount === undefined || Number(amount) < 0) {
      res.status(400).json({ success: false, message: 'Valid amount is required' });
      return;
    }
    if (!paymentMethod || !paymentMethod.trim()) {
      res.status(400).json({ success: false, message: 'Payment method is required' });
      return;
    }

    const generatedTxnId = transactionId?.trim() || `TXN-TOP-${Date.now()}`;
    const totalCoins = Number(coins) + (Number(bonusCoins) || 0);

    const newRecharge = new Recharge({
      userName: userName.trim(),
      userEmail: userEmail?.trim() || '',
      userPhone: userPhone?.trim() || '',
      userAvatar: userAvatar?.trim() || '',
      userRole,
      packageName: packageName.trim(),
      coins: Number(coins),
      bonusCoins: Number(bonusCoins) || 0,
      totalCoins,
      amount: Number(amount),
      currency: currency.trim().toUpperCase(),
      paymentMethod: paymentMethod.trim(),
      transactionId: generatedTxnId,
      gatewayTransactionId: gatewayTransactionId?.trim() || '',
      paymentPhone: paymentPhone?.trim() || '',
      paymentAccount: paymentAccount?.trim() || '',
      status,
      adminNote: adminNote?.trim() || '',
    });

    await newRecharge.save();

    res.status(201).json({
      success: true,
      message: 'Recharge transaction created successfully',
      data: newRecharge,
    });
  } catch (error: any) {
    console.error('Error creating recharge:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create recharge transaction',
      error: error.message,
    });
  }
};

export const deleteRecharge = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const recharge = await Recharge.findByIdAndDelete(id);

    if (!recharge) {
      res.status(404).json({ success: false, message: 'Recharge transaction not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Recharge transaction deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting recharge:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete recharge',
      error: error.message,
    });
  }
};
