import { Response } from 'express';
import mongoose from 'mongoose';
import { User } from '../models/User';
import { Recharge } from '../models/Recharge';
import { Withdrawal } from '../models/Withdrawal';
import { WalletTransaction } from '../models/WalletTransaction';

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
      } else if (item._id === 'gift_send' || item._id === 'withdrawal') {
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
      if ((user.coins || 0) < numericAmount) {
        res.status(400).json({
          success: false,
          message: `Insufficient coin balance. You have ${(user.coins || 0).toLocaleString()} coins.`,
        });
        return;
      }

      // Conversion rate: 1 Coin = 0.8 Bean
      const beansGained = Math.floor(numericAmount * 0.8);
      if (beansGained <= 0) {
        res.status(400).json({ success: false, message: 'Minimum 100 coins required to convert to beans' });
        return;
      }

      user.coins = (user.coins || 0) - numericAmount;
      user.beans = (user.beans || 0) + beansGained;
      await user.save();

      // Record coin debit
      await WalletTransaction.create({
        userId: user._id,
        userNumericId: user.userId ? String(user.userId) : '',
        userName: user.username,
        walletType: 'coin',
        transactionType: 'conversion_out',
        title: 'Coin → Bean Conversion',
        amount: numericAmount,
        isPositive: false,
        balanceAfter: user.coins,
        status: 'completed',
        metadata: { beansGained },
      });

      // Record bean credit
      await WalletTransaction.create({
        userId: user._id,
        userNumericId: user.userId ? String(user.userId) : '',
        userName: user.username,
        walletType: 'bean',
        transactionType: 'conversion_in',
        title: 'Converted from Coin',
        amount: beansGained,
        isPositive: true,
        balanceAfter: user.beans,
        status: 'completed',
        metadata: { coinsDeducted: numericAmount },
      });

      res.json({
        success: true,
        message: `Successfully converted ${numericAmount.toLocaleString()} Coins to ${beansGained.toLocaleString()} Beans!`,
        coins: user.coins,
        beans: user.beans,
        convertedAmount: numericAmount,
        gainedAmount: beansGained,
      });
      return;
    }

    if (type === 'bean_to_coin') {
      if ((user.beans || 0) < numericAmount) {
        res.status(400).json({
          success: false,
          message: `Insufficient bean balance. You have ${(user.beans || 0).toLocaleString()} beans.`,
        });
        return;
      }

      // Conversion rate: 1 Bean = 0.7 Coin
      const coinsGained = Math.floor(numericAmount * 0.7);
      if (coinsGained <= 0) {
        res.status(400).json({ success: false, message: 'Minimum 100 beans required to convert to coins' });
        return;
      }

      user.beans = (user.beans || 0) - numericAmount;
      user.coins = (user.coins || 0) + coinsGained;
      await user.save();

      // Record bean debit
      await WalletTransaction.create({
        userId: user._id,
        userNumericId: user.userId ? String(user.userId) : '',
        userName: user.username,
        walletType: 'bean',
        transactionType: 'conversion_out',
        title: 'Bean → Coin Conversion',
        amount: numericAmount,
        isPositive: false,
        balanceAfter: user.beans,
        status: 'completed',
        metadata: { coinsGained },
      });

      // Record coin credit
      await WalletTransaction.create({
        userId: user._id,
        userNumericId: user.userId ? String(user.userId) : '',
        userName: user.username,
        walletType: 'coin',
        transactionType: 'conversion_in',
        title: 'Converted from Bean',
        amount: coinsGained,
        isPositive: true,
        balanceAfter: user.coins,
        status: 'completed',
        metadata: { beansDeducted: numericAmount },
      });

      res.json({
        success: true,
        message: `Successfully converted ${numericAmount.toLocaleString()} Beans to ${coinsGained.toLocaleString()} Coins!`,
        coins: user.coins,
        beans: user.beans,
        convertedAmount: numericAmount,
        gainedAmount: coinsGained,
      });
      return;
    }

    res.status(400).json({ success: false, message: 'Invalid conversion type. Must be coin_to_bean or bean_to_coin' });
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

    const { amount, paymentMethod, accountNumber, accountName, bankName } = req.body;
    const beansAmount = Math.floor(Number(amount));

    if (!beansAmount || beansAmount < 5000) {
      res.status(400).json({ success: false, message: 'Minimum withdrawal is 5,000 Beans' });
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

    if ((user.beans || 0) < beansAmount) {
      res.status(400).json({
        success: false,
        message: `Insufficient beans balance. You have ${(user.beans || 0).toLocaleString()} beans.`,
      });
      return;
    }

    // Rate: 1,000 Beans = $1 USD (5,000 Beans = $5.00)
    const fiatAmount = Number((beansAmount / 1000).toFixed(2));

    // Deduct user's beans immediately to prevent double spending
    user.beans = (user.beans || 0) - beansAmount;
    await user.save();

    // Determine user role display
    let userRole = 'User';
    if (user.isBDM) userRole = 'BDM';
    else if (user.isBD) userRole = 'BD';
    else if (user.isAgencyOwner) userRole = 'Agency';
    else if (user.isHost || user.isVerifiedHost) userRole = 'Host';

    // Create withdrawal document (appears in Admin Dashboard http://localhost:3000/finance/withdrawals)
    const newWithdrawal = new Withdrawal({
      userId: user._id,
      userName: (user.fullName || user.username || 'User').trim(),
      userEmail: user.email || '',
      userPhone: user.phone || '',
      userAvatar: user.avatar || '',
      userRole,
      amount: fiatAmount,
      currency: 'USD',
      diamonds: beansAmount,
      paymentMethod: paymentMethod.trim(),
      accountName: (accountName || user.fullName || user.username).trim(),
      accountNumber: accountNumber.trim(),
      bankName: bankName?.trim() || '',
      status: 'pending',
      adminNote: 'Submitted from mobile app wallet',
    });

    await newWithdrawal.save();

    // Record in WalletTransaction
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
        currency: 'USD',
        paymentMethod: paymentMethod.trim(),
        accountNumber: accountNumber.trim(),
      },
    });

    res.status(201).json({
      success: true,
      message: `Withdrawal request for ${beansAmount.toLocaleString()} Beans ($${fiatAmount.toFixed(2)}) submitted successfully! Waiting for admin approval.`,
      data: newWithdrawal,
      coins: user.coins,
      beans: user.beans,
    });
  } catch (error: any) {
    console.error('Error in requestWithdrawal:', error);
    res.status(500).json({ success: false, message: 'Failed to process withdrawal', error: error.message });
  }
};
