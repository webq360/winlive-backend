import { Request, Response } from 'express';
import { Recharge } from '../models/Recharge';
import { CoinSeller } from '../models/CoinSeller';
import { User } from '../models/User';
import { WalletTransaction } from '../models/WalletTransaction';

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

    const existing = await Recharge.findById(id);
    if (!existing) {
      res.status(404).json({ success: false, message: 'Recharge transaction not found' });
      return;
    }

    if (existing.status === 'completed') {
      res.status(400).json({ success: false, message: 'Recharge transaction is already completed and credited' });
      return;
    }

    // Atomically mark completed FIRST so concurrent approval clicks cannot double-credit
    const recharge = await Recharge.findOneAndUpdate(
      { _id: id, status: { $ne: 'completed' } },
      {
        $set: {
          status: 'completed',
          ...(gatewayTransactionId ? { gatewayTransactionId: gatewayTransactionId.trim() } : {}),
          adminNote: adminNote?.trim() || 'Manual TopUp approved and coins credited to wallet.',
          processedAt: new Date(),
          ...(processedBy ? { processedBy } : {}),
        },
      },
      { new: true }
    );

    if (!recharge) {
      res.status(400).json({ success: false, message: 'Recharge transaction is already completed and credited' });
      return;
    }

    const coinsToCredit = recharge.totalCoins || (recharge.coins + (recharge.bonusCoins || 0));

    // 1. Credit coins to Coin Seller if applicable (atomic $inc)
    let seller = null;
    if (recharge.userId) {
      seller = await CoinSeller.findOne({ userId: recharge.userId });
    }
    if (!seller && recharge.userNumericId) {
      seller = await CoinSeller.findOne({ userNumericId: String(recharge.userNumericId) });
    }
    if (!seller && recharge.userName) {
      seller = await CoinSeller.findOne({
        $or: [
          { merchantName: recharge.userName },
          { ownerName: recharge.userName },
          { phone: recharge.userPhone },
        ],
      });
    }

    const isSellerStockPurchase =
      recharge.userRole === 'Coin Seller' ||
      recharge.packageName?.toLowerCase().includes('seller') ||
      recharge.packageName?.toLowerCase().includes('reseller') ||
      recharge.packageName?.toLowerCase().includes('wholesale');

    if (seller && isSellerStockPurchase) {
      await CoinSeller.findByIdAndUpdate(seller._id, {
        $inc: { coinBalance: coinsToCredit },
      });
    } else {
      if (recharge.userId) {
        await User.findByIdAndUpdate(recharge.userId, {
          $inc: { coins: coinsToCredit },
        });
      } else if (recharge.userNumericId) {
        await User.findOneAndUpdate(
          { userId: Number(recharge.userNumericId) },
          { $inc: { coins: coinsToCredit } }
        );
      }
    }

    // 3. Upsert completed WalletTransaction record for the user
    try {
      const targetUserId = recharge.userId || (await User.findOne({ userId: Number(recharge.userNumericId) }))?._id;
      if (targetUserId) {
        if (!(seller && isSellerStockPurchase)) {
          req.app.get('socketService')?.emitHomeCountersChanged(String(targetUserId));
        }
        await WalletTransaction.findOneAndUpdate(
          { referenceId: recharge._id.toString() },
          {
            userId: targetUserId,
            userNumericId: recharge.userNumericId || '',
            userName: recharge.userName,
            walletType: 'coin',
            transactionType: 'recharge',
            title: `Recharge (${recharge.packageName || 'Coin Pack'})`,
            amount: coinsToCredit,
            isPositive: true,
            status: 'completed',
            referenceId: recharge._id.toString(),
            metadata: {
              fiatAmount: recharge.amount,
              ...(recharge.currency === 'USD' ? { amountUSD: recharge.amount } : {}),
              currency: recharge.currency,
              paymentMethod: recharge.paymentMethod,
              transactionId: recharge.transactionId,
            },
          },
          { upsert: true, new: true }
        );
      }
    } catch (logErr) {
      console.warn('Could not upsert WalletTransaction on recharge approval:', logErr);
    }

    res.json({
      success: true,
      message: `Recharge transaction approved and ${coinsToCredit.toLocaleString()} coins credited successfully!`,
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

    if (recharge.status === 'completed') {
      res.status(400).json({ success: false, message: 'Cannot cancel an already completed and credited recharge' });
      return;
    }

    recharge.status = 'failed';
    recharge.failureReason = failureReason?.trim() || 'Payment not verified / Rejected by admin';
    if (adminNote) recharge.adminNote = adminNote.trim();
    recharge.processedAt = new Date();
    if (processedBy) recharge.processedBy = processedBy;

    await recharge.save();

    res.json({
      success: true,
      message: 'Recharge transaction rejected successfully. No coins credited.',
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
      userId,
      userNumericId,
      userName,
      userEmail,
      userPhone,
      userAvatar,
      userRole = 'User',
      packageName,
      coins,
      bonusCoins = 0,
      amount,
      currency = 'BDT',
      paymentMethod,
      transactionId,
      gatewayTransactionId,
      paymentPhone,
      paymentAccount,
      bankName,
      branchName,
      accountNumber,
      proofImage,
      status = 'pending',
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

    const existingTxn = await Recharge.findOne({ transactionId: generatedTxnId });
    if (existingTxn) {
      res.status(400).json({ success: false, message: 'This Transaction ID has already been recorded' });
      return;
    }

    const requester = (req as any).user;
    const isAdminRequester = requester?.role === 'admin' || requester?.role === 'superadmin';
    const effectiveUserId = isAdminRequester ? (userId || undefined) : (requester?.id || requester?._id || userId || undefined);
    const effectiveStatus = isAdminRequester ? (status || 'pending') : 'pending';

    const newRecharge = new Recharge({
      userId: effectiveUserId,
      userNumericId: userNumericId ? String(userNumericId).trim() : '',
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
      bankName: bankName?.trim() || '',
      branchName: branchName?.trim() || '',
      accountNumber: accountNumber?.trim() || '',
      proofImage: proofImage?.trim() || '',
      status: effectiveStatus,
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
