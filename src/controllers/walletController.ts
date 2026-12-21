import { Response } from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User';
import { Setting } from '../models/Setting';
import { Recharge } from '../models/Recharge';
import { Withdrawal } from '../models/Withdrawal';
import { WalletTransaction } from '../models/WalletTransaction';
import { getWithdrawalTerms } from '../services/withdrawalCurrency';
import { Country } from '../models/Country';
import { PaymentMethod } from '../models/PaymentMethod';
import { selectCountryPaymentMethods } from '../utils/countryPaymentMethods';

export const getWithdrawalQuote = async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.user?.id).select('country');
    if (!user) { res.status(404).json({ success: false, message: 'User not found' }); return; }
    const data = await getWithdrawalTerms(user.country || '');
    res.json({ success: true, data: { ...data, country: user.country } });
  } catch (error: any) {
    res.status(503).json({ success: false, message: error.message });
  }
};

// Per-user lock set to prevent concurrent withdrawal/conversion double-spend races
const activeBeanOperations = new Set<string>();

async function getPendingWithdrawalBeans(userId: mongoose.Types.ObjectId | string): Promise<number> {
  const agg = await Withdrawal.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), status: 'pending' } },
    { $group: { _id: null, totalBeans: { $sum: { $ifNull: ['$diamonds', 0] } } } },
  ]);
  return Number(agg?.[0]?.totalBeans || 0);
}

/**
 * Helper to format date in standard readable format
 */
const formatDate = (date: Date): string => {
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(date));
};

/**
 * GET /api/wallet/summary
 * Live wallet stats (Total Purchased, Spent, Converted, Earned, Withdrawn, Current Balances)
 */
export const getWalletSummary = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const userObjId = new mongoose.Types.ObjectId(userId);

    // 1. Total Coins Purchased (completed recharges)
    const rechargeAgg = await Recharge.aggregate([
      {
        $match: {
          $or: [
            { userId: userObjId },
            ...(user.userId ? [{ userNumericId: String(user.userId) }] : []),
          ],
          status: 'completed',
        },
      },
      {
        $group: {
          _id: null,
          totalPurchased: { $sum: '$totalCoins' },
        },
      },
    ]);
    const totalPurchased = rechargeAgg[0]?.totalPurchased || 0;

    // 2. Coin Transaction stats (Spent & Converted)
    const coinTxAgg = await WalletTransaction.aggregate([
      {
        $match: {
          userId: userObjId,
          walletType: 'coin',
        },
      },
      {
        $group: {
          _id: '$transactionType',
          totalAmount: { $sum: '$amount' },
        },
      },
    ]);

    let totalCoinSpent = 0;
    let totalCoinConverted = 0;

    coinTxAgg.forEach((item) => {
      if (item._id === 'conversion_out') {
        totalCoinConverted += item.totalAmount;
        totalCoinSpent += item.totalAmount;
      } else if (['gift_send', 'withdrawal', 'store_purchase'].includes(item._id)) {
        totalCoinSpent += item.totalAmount;
      }
    });

    // 3. Bean Stats (Earned, Withdrawn, Converted)
    const withdrawalAgg = await Withdrawal.aggregate([
      {
        $match: {
          $or: [
            { userId: userObjId },
            { userName: user.username },
          ],
          status: { $in: ['pending', 'accepted'] },
        },
      },
      {
        $group: {
          _id: null,
          totalWithdrawn: { $sum: '$diamonds' },
        },
      },
    ]);
    const totalWithdrawn = withdrawalAgg[0]?.totalWithdrawn || 0;

    const beanTxAgg = await WalletTransaction.aggregate([
      {
        $match: {
          userId: userObjId,
          walletType: 'bean',
        },
      },
      {
        $group: {
          _id: '$transactionType',
          totalAmount: { $sum: '$amount' },
        },
      },
    ]);

    let totalBeanEarned = 0;
    let totalBeanConverted = 0;

    beanTxAgg.forEach((item) => {
      if (item._id === 'conversion_out') {
        totalBeanConverted += item.totalAmount;
      } else if (item._id === 'gift_receive' || item._id === 'earning' || item._id === 'bonus') {
        totalBeanEarned += item.totalAmount;
      }
    });

    res.json({
      success: true,
      data: {
        coin: {
          balance: user.coins || 0,
          totalPurchased,
          totalSpent: totalCoinSpent,
          totalConverted: totalCoinConverted,
        },
        bean: {
          balance: user.beans || 0,
          totalEarned: totalBeanEarned,
          totalWithdrawn,
          totalConverted: totalBeanConverted,
        },
      },
    });
  } catch (error: any) {
    console.error('Error in getWalletSummary:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch wallet summary', error: error.message });
  }
};

/**
 * GET /api/wallet/history
 * Fetch real combined transaction history for coin and bean
 */
export const getWalletHistory = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { type, limit = 50 } = req.query;
    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const userObjId = new mongoose.Types.ObjectId(userId);

    // Filter by walletType if requested
    const filter: any = { userId: userObjId };
    if (type === 'coin' || type === 'bean') {
      filter.walletType = type;
    }

    // 1. Fetch transactions from WalletTransaction
    const txRecords = await WalletTransaction.find(filter)
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();

    // 2. Fetch Recharges for this user and map to coin transactions
    const recharges = await Recharge.find({
      $or: [
        { userId: userObjId },
        ...(user.userId ? [{ userNumericId: String(user.userId) }] : []),
      ],
    })
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();

    // 3. Fetch Withdrawals for this user and map to bean transactions
    const withdrawals = await Withdrawal.find({
      $or: [
        { userId: userObjId },
        { userName: user.username },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();

    // Set of referenceIds already in txRecords to prevent duplicate entries
    const existingRefIds = new Set(txRecords.map((t) => t.referenceId).filter(Boolean));

    const combinedList: any[] = [];

    // Add wallet transactions
    txRecords.forEach((tx) => {
      combinedList.push({
        id: tx._id.toString(),
        referenceId: tx.referenceId || '',
        title: tx.title,
        amount: `${tx.isPositive ? '+' : '-'}${Number(tx.amount).toLocaleString()}`,
        rawAmount: tx.amount,
        isPositive: tx.isPositive,
        date: formatDate(tx.createdAt),
        rawDate: tx.createdAt,
        status: tx.status,
        walletType: tx.walletType,
        transactionType: tx.transactionType,
      });
    });

    // Add recharges if not already present
    if (!type || type === 'coin') {
      recharges.forEach((r) => {
        const refId = r._id.toString();
        if (!existingRefIds.has(refId) && !existingRefIds.has(r.transactionId)) {
          const isPending = r.status === 'pending';
          const isFailed = r.status === 'failed' || r.status === 'rejected';
          combinedList.push({
            id: refId,
            title: `Recharge (${r.packageName || 'Coin Pack'})`,
            amount: `+${(r.totalCoins || r.coins).toLocaleString()}`,
            rawAmount: r.totalCoins || r.coins,
            isPositive: !isFailed,
            date: formatDate(r.createdAt),
            rawDate: r.createdAt,
            status: r.status,
            walletType: 'coin',
            transactionType: 'recharge',
            isPending,
          });
        }
      });
    }

    // Add withdrawals if not already present
    if (!type || type === 'bean') {
      withdrawals.forEach((w) => {
        const refId = w._id.toString();
        if (!existingRefIds.has(refId) && !existingRefIds.has(w.transactionId)) {
          const isPending = w.status === 'pending';
          const diamonds = w.diamonds || Math.round(w.amount * 1000);
          combinedList.push({
            id: refId,
            referenceId: refId,
            title: `Withdrawal (${w.paymentMethod})`,
            amount: `-${diamonds.toLocaleString()}`,
            rawAmount: diamonds,
            isPositive: false,
            date: formatDate(w.createdAt),
            rawDate: w.createdAt,
            status: w.status,
            walletType: 'bean',
            transactionType: 'withdrawal',
            isPending,
          });
        }
      });
    }

    // Sort descending by rawDate
    combinedList.sort((a, b) => new Date(b.rawDate).getTime() - new Date(a.rawDate).getTime());

    res.json({
      success: true,
      total: combinedList.length,
      data: combinedList.slice(0, Number(limit)),
    });
  } catch (error: any) {
    console.error('Error in getWalletHistory:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch wallet history', error: error.message });
  }
};

/**
 * POST /api/wallet/convert
 * Convert Coin ⇄ Bean atomically
 */
export const convertBalance = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { type, amount } = req.body;
    const numericAmount = Math.floor(Number(amount));

    if (!type || !numericAmount || numericAmount <= 0) {
      res.status(400).json({ success: false, message: 'Valid type and positive amount are required' });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if (type === 'coin_to_bean') {
      res.status(400).json({
        success: false,
        message: 'Coin to Bean conversion is disabled. Only Bean to Coin conversion is permitted.',
      });
      return;
    }

    if (type === 'bean_to_coin') {
      const lockKey = String(userId);
      if (activeBeanOperations.has(lockKey)) {
        res.status(429).json({ success: false, message: 'Another wallet operation is in progress. Please retry.' });
        return;
      }
      activeBeanOperations.add(lockKey);
      try {
        const pendingBeans = await getPendingWithdrawalBeans(user._id);
        const availableBeans = Math.max(0, (user.beans || 0) - pendingBeans);
        if (availableBeans < numericAmount) {
          res.status(400).json({
            success: false,
            message: `Insufficient available bean balance (${availableBeans.toLocaleString()} beans available; ${pendingBeans.toLocaleString()} reserved for pending withdrawals).`,
          });
          return;
        }

        // Fetch dynamic conversion rate from Setting model
        const setting = await Setting.findOne();
        const rate = (setting && typeof setting.beanToCoinRate === 'number' && setting.beanToCoinRate > 0)
          ? setting.beanToCoinRate
          : 1.0;
        const minConvert = (setting && typeof setting.minBeanToCoinConvert === 'number')
          ? setting.minBeanToCoinConvert
          : 100;

        if (numericAmount < minConvert) {
          res.status(400).json({
            success: false,
            message: `Minimum ${minConvert.toLocaleString()} beans required to convert to coins`,
          });
          return;
        }

        const coinsGained = Math.floor(numericAmount * rate);
        if (coinsGained <= 0) {
          res.status(400).json({
            success: false,
            message: `Conversion result is 0 coins. Minimum ${minConvert.toLocaleString()} beans required.`,
          });
          return;
        }

        // Atomic balance deduction + coin credit
        const updatedUser = await User.findOneAndUpdate(
          { _id: user._id, beans: { $gte: numericAmount + pendingBeans } },
          { $inc: { beans: -numericAmount, coins: coinsGained } },
          { new: true }
        );
        if (!updatedUser) {
          res.status(400).json({
            success: false,
            message: 'Insufficient available bean balance for conversion.',
          });
          return;
        }

        // Record bean debit
        await WalletTransaction.create({
          userId: updatedUser._id,
          userNumericId: updatedUser.userId ? String(updatedUser.userId) : '',
          userName: updatedUser.username,
          walletType: 'bean',
          transactionType: 'conversion_out',
          title: 'Bean → Coin Conversion',
          amount: numericAmount,
          isPositive: false,
          balanceAfter: updatedUser.beans,
          status: 'completed',
          metadata: { coinsGained, rate },
        });

        // Record coin credit
        await WalletTransaction.create({
          userId: updatedUser._id,
          userNumericId: updatedUser.userId ? String(updatedUser.userId) : '',
          userName: updatedUser.username,
          walletType: 'coin',
          transactionType: 'conversion_in',
          title: 'Converted from Bean',
          amount: coinsGained,
          isPositive: true,
          balanceAfter: updatedUser.coins,
          status: 'completed',
          metadata: { beansDeducted: numericAmount, rate },
        });

        req.app.get('socketService')?.emitHomeCountersChanged(String(userId));
        res.json({
          success: true,
          message: `Successfully converted ${numericAmount.toLocaleString()} Beans to ${coinsGained.toLocaleString()} Coins! (Rate: 1 Bean = ${rate} Coins)`,
          coins: updatedUser.coins,
          beans: updatedUser.beans,
          convertedAmount: numericAmount,
          gainedAmount: coinsGained,
          rate,
        });
        return;
      } finally {
        activeBeanOperations.delete(lockKey);
      }
    }

    res.status(400).json({ success: false, message: 'Invalid conversion type. Must be bean_to_coin' });
  } catch (error: any) {
    console.error('Error in convertBalance:', error);
    res.status(500).json({ success: false, message: 'Failed to convert balance', error: error.message });
  }
};

/**
 * POST /api/wallet/withdraw
 * Create real bean withdrawal request and deduct beans from user account
 */
export const requestWithdrawal = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { amount, paymentMethod, paymentMethodId, accountNumber, accountName, bankName, branchName, routingNumber, swiftCode } = req.body;
    const beansAmount = Math.floor(Number(amount));

    if (!beansAmount || beansAmount <= 0) {
      res.status(400).json({ success: false, message: 'Invalid withdrawal amount' });
      return;
    }

    if (!paymentMethod || !paymentMethod.trim()) {
      res.status(400).json({ success: false, message: 'Payment method is required' });
      return;
    }

    if (!accountNumber || !accountNumber.trim()) {
      res.status(400).json({ success: false, message: 'Account number is required' });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const [countries, activeMethods] = await Promise.all([
      Country.find({}).select('name isoCode isDefault').lean(),
      PaymentMethod.find({ isActive: true }).lean(),
    ]);
    const allowedMethods = selectCountryPaymentMethods(activeMethods, countries, user.country || '');
    const selectedMethods = allowedMethods.filter(m => paymentMethodId
      ? m._id.toString() === String(paymentMethodId) && m.name === paymentMethod.trim()
      : m.name === paymentMethod.trim());
    if (selectedMethods.length !== 1) {
      res.status(400).json({ success: false, message: 'Please select an available payment method for your country.' });
      return;
    }

    let terms;
    try {
      terms = await getWithdrawalTerms(user.country || '');
    } catch (error: any) {
      res.status(503).json({ success: false, message: error.message });
      return;
    }
    const minWithdrawBeans = terms.minimumBeans;

    if (beansAmount < minWithdrawBeans) {
      res.status(400).json({
        success: false,
        message: `Minimum ${minWithdrawBeans.toLocaleString()} beans required to withdraw (${terms.minimumAmount.toFixed(2)} ${terms.currency})`,
      });
      return;
    }

    const lockKey = String(userId);
    if (activeBeanOperations.has(lockKey)) {
      res.status(429).json({ success: false, message: 'Another withdrawal request is in progress. Please wait.' });
      return;
    }
    activeBeanOperations.add(lockKey);
    try {
      const pendingBeans = await getPendingWithdrawalBeans(user._id);
      const availableBeans = Math.max(0, (user.beans || 0) - pendingBeans);
      if (availableBeans < beansAmount) {
        res.status(400).json({
          success: false,
          message: `Insufficient available beans. You have ${(user.beans || 0).toLocaleString()} beans (${pendingBeans.toLocaleString()} reserved in pending withdrawals).`,
        });
        return;
      }

      // Dynamic fiat calculation based on admin configured bean default price
      const fiatAmount = Number((beansAmount * terms.ratePerBean).toFixed(2));
      if (!Number.isFinite(fiatAmount) || fiatAmount < 0.01) {
        res.status(400).json({ success: false, message: 'Withdrawal amount is too small in your local currency.' });
        return;
      }

      // Determine user role display
      let userRole = 'User';
      if (user.isBDM) userRole = 'BDM';
      else if (user.isBD) userRole = 'BD';
      else if (user.isAgencyOwner) userRole = 'Agency';
      else if (user.isHost || user.isVerifiedHost) userRole = 'Host';

      // Create withdrawal document (appears in Admin Dashboard)
      const newWithdrawal = new Withdrawal({
        userId: user._id,
        userName: (user.fullName || user.username || 'User').trim(),
        userEmail: user.email || '',
        userPhone: user.phone || '',
        userAvatar: user.avatar || '',
        userRole,
        amount: fiatAmount,
        currency: terms.currency,
        diamonds: beansAmount,
        paymentMethod: paymentMethod.trim(),
        accountName: (accountName || user.fullName || user.username).trim(),
        accountNumber: accountNumber.trim(),
        bankName: bankName?.trim() || '',
        branchName: branchName?.trim() || '',
        routingNumber: routingNumber?.trim() || '',
        swiftCode: swiftCode?.trim() || '',
        status: 'pending',
        adminNote: 'Submitted from mobile app wallet (Pending Admin Approval)',
      });

      await newWithdrawal.save();

      // Record in WalletTransaction with pending status
      await WalletTransaction.create({
        userId: user._id,
        userNumericId: user.userId ? String(user.userId) : '',
        userName: user.username,
        walletType: 'bean',
        transactionType: 'withdrawal',
        title: `Withdrawal (${paymentMethod.trim()})`,
        amount: beansAmount,
        isPositive: false,
        balanceAfter: user.beans,
        status: 'pending',
        referenceId: newWithdrawal._id.toString(),
        metadata: {
          fiatAmount,
          currency: terms.currency,
          paymentMethod: paymentMethod.trim(),
          accountNumber: accountNumber.trim(),
        },
      });

      res.status(201).json({
        success: true,
        message: `Withdrawal request for ${beansAmount.toLocaleString()} Beans (${fiatAmount.toFixed(2)} ${terms.currency}) submitted successfully! Waiting for admin approval.`,
        data: newWithdrawal,
        coins: user.coins,
        beans: user.beans,
      });
    } finally {
      activeBeanOperations.delete(lockKey);
    }
  } catch (error: any) {
    console.error('Error in requestWithdrawal:', error);
    res.status(500).json({ success: false, message: 'Failed to process withdrawal', error: error.message });
  }
};

/**
 * POST /api/wallet/withdraw/:id/cancel
 * Cancel a pending withdrawal request by user before admin approval
 */
export const cancelWithdrawalByUser = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const { id } = req.params;
    const withdrawal = await Withdrawal.findById(id);

    if (!withdrawal) {
      res.status(404).json({ success: false, message: 'Withdrawal request not found' });
      return;
    }

    // Verify ownership
    if (withdrawal.userId && withdrawal.userId.toString() !== userId.toString()) {
      res.status(403).json({ success: false, message: 'You are not authorized to cancel this withdrawal request' });
      return;
    }

    if (withdrawal.status !== 'pending') {
      res.status(400).json({
        success: false,
        message: `Cannot cancel a withdrawal request with status "${withdrawal.status}". Only pending requests can be cancelled.`,
      });
      return;
    }

    withdrawal.status = 'cancelled';
    withdrawal.adminNote = 'Cancelled by user from mobile app';
    withdrawal.processedAt = new Date();
    await withdrawal.save();

    // Update corresponding WalletTransaction
    await WalletTransaction.findOneAndUpdate(
      { referenceId: withdrawal._id.toString() },
      { status: 'cancelled' }
    );

    res.json({
      success: true,
      message: 'Withdrawal request cancelled successfully.',
      data: withdrawal,
    });
  } catch (error: any) {
    console.error('Error in cancelWithdrawalByUser:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel withdrawal request', error: error.message });
  }
};
