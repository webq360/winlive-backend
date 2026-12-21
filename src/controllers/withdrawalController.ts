import { Request, Response } from 'express';
import { Withdrawal } from '../models/Withdrawal';
import { User } from '../models/User';
import { WalletTransaction } from '../models/WalletTransaction';

export const getAllWithdrawals = async (req: Request, res: Response): Promise<void> => {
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

    // Status filter
    if (status && status !== 'all') {
      if (status === 'rejected') {
        filter.status = { $in: ['rejected', 'cancelled'] };
      } else {
        filter.status = status;
      }
    }

    // Payment Method filter
    if (paymentMethod && paymentMethod !== 'all') {
      filter.paymentMethod = paymentMethod;
    }

    // Date range filter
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

    // Search query
    if (search && (search as string).trim()) {
      const searchRegex = new RegExp((search as string).trim(), 'i');
      filter.$or = [
        { userName: searchRegex },
        { userEmail: searchRegex },
        { accountName: searchRegex },
        { accountNumber: searchRegex },
        { bankName: searchRegex },
        { transactionId: searchRegex },
        { paymentMethod: searchRegex },
      ];
    }

    let sortOption: any = { createdAt: -1 };
    if (sort === 'oldest') sortOption = { createdAt: 1 };
    if (sort === 'amount_desc') sortOption = { amount: -1 };
    if (sort === 'amount_asc') sortOption = { amount: 1 };

    const withdrawals = await Withdrawal.find(filter).sort(sortOption);

    res.json({
      success: true,
      withdrawals,
      data: withdrawals,
    });
  } catch (error: any) {
    console.error('Error fetching withdrawals:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch withdrawals',
      error: error.message,
    });
  }
};

export const getWithdrawalStats = async (_req: Request, res: Response): Promise<void> => {
  try {
    const all = await Withdrawal.find();

    const pending = all.filter((w) => w.status === 'pending');
    const accepted = all.filter((w) => w.status === 'accepted');
    const rejected = all.filter((w) => w.status === 'rejected' || w.status === 'cancelled');

    const totalAmount = all.reduce((sum, w) => sum + (w.amount || 0), 0);
    const acceptedAmount = accepted.reduce((sum, w) => sum + (w.amount || 0), 0);
    const pendingAmount = pending.reduce((sum, w) => sum + (w.amount || 0), 0);
    const rejectedAmount = rejected.reduce((sum, w) => sum + (w.amount || 0), 0);

    const totalDiamonds = all.reduce((sum, w) => sum + (w.diamonds || 0), 0);
    const acceptedDiamonds = accepted.reduce((sum, w) => sum + (w.diamonds || 0), 0);
    const pendingDiamonds = pending.reduce((sum, w) => sum + (w.diamonds || 0), 0);

    res.json({
      success: true,
      data: {
        totalRequests: all.length,
        pendingRequests: pending.length,
        acceptedRequests: accepted.length,
        rejectedRequests: rejected.length,
        totalAmount,
        acceptedAmount,
        pendingAmount,
        rejectedAmount,
        totalDiamonds,
        acceptedDiamonds,
        pendingDiamonds,
      },
    });
  } catch (error: any) {
    console.error('Error fetching withdrawal stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch withdrawal stats',
      error: error.message,
    });
  }
};

export const getWithdrawalById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const withdrawal = await Withdrawal.findById(id);

    if (!withdrawal) {
      res.status(404).json({ success: false, message: 'Withdrawal not found' });
      return;
    }

    res.json({
      success: true,
      data: withdrawal,
    });
  } catch (error: any) {
    console.error('Error fetching withdrawal by ID:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch withdrawal',
      error: error.message,
    });
  }
};

export const acceptWithdrawal = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { transactionId, adminNote, processedBy } = req.body;

    // Atomically lock withdrawal from 'pending' -> 'accepted' to prevent double-approval races
    const existing = await Withdrawal.findById(id);
    if (!existing) {
      res.status(404).json({ success: false, message: 'Withdrawal request not found' });
      return;
    }

    if (existing.status !== 'pending') {
      const msg =
        existing.status === 'cancelled'
          ? 'Withdrawal request was cancelled by user'
          : `Withdrawal request is already ${existing.status}`;
      res.status(400).json({ success: false, message: msg });
      return;
    }

    const beansToDeduct = existing.diamonds || Math.round(existing.amount * 1000);
    if (existing.userId) {
      const updatedUser = await User.findOneAndUpdate(
        { _id: existing.userId, beans: { $gte: beansToDeduct } },
        { $inc: { beans: -beansToDeduct } },
        { new: true }
      );
      if (!updatedUser) {
        const userDoc = await User.findById(existing.userId).select('beans');
        res.status(400).json({
          success: false,
          message: `Cannot accept: User only has ${(userDoc?.beans || 0).toLocaleString()} beans, but withdrawal requires ${beansToDeduct.toLocaleString()} beans.`,
        });
        return;
      }
    }

    const withdrawal = await Withdrawal.findOneAndUpdate(
      { _id: id, status: 'pending' },
      {
        $set: {
          status: 'accepted',
          transactionId: transactionId?.trim() || `TXN-WDL-${Date.now()}`,
          adminNote: adminNote?.trim() || existing.adminNote || 'Payout approved and transferred.',
          processedAt: new Date(),
          ...(processedBy ? { processedBy } : {}),
        },
      },
      { new: true }
    );

    if (!withdrawal) {
      // Refund beans if withdrawal changed state concurrently
      if (existing.userId) {
        await User.findByIdAndUpdate(existing.userId, { $inc: { beans: beansToDeduct } });
      }
      res.status(400).json({ success: false, message: 'Withdrawal request was already processed concurrently' });
      return;
    }

    // Update status in WalletTransaction
    await WalletTransaction.findOneAndUpdate(
      { referenceId: withdrawal._id.toString() },
      { status: 'completed' }
    );

    res.json({
      success: true,
      message: 'Withdrawal request accepted successfully and beans deducted from user account.',
      data: withdrawal,
    });
  } catch (error: any) {
    console.error('Error accepting withdrawal:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to accept withdrawal',
      error: error.message,
    });
  }
};

export const rejectWithdrawal = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { rejectionReason, adminNote, processedBy } = req.body;

    const withdrawal = await Withdrawal.findById(id);
    if (!withdrawal) {
      res.status(404).json({ success: false, message: 'Withdrawal request not found' });
      return;
    }

    if (withdrawal.status === 'accepted') {
      res.status(400).json({ success: false, message: 'Cannot reject an already accepted withdrawal' });
      return;
    }

    if (withdrawal.status === 'rejected' || withdrawal.status === 'cancelled') {
      res.status(400).json({ success: false, message: `Withdrawal request is already ${withdrawal.status}` });
      return;
    }

    withdrawal.status = 'rejected';
    withdrawal.rejectionReason = rejectionReason?.trim() || 'Invalid payment credentials or suspicious activity';
    if (adminNote) withdrawal.adminNote = adminNote.trim();
    withdrawal.processedAt = new Date();
    if (processedBy) withdrawal.processedBy = processedBy;

    await withdrawal.save();

    // Beans were NOT deducted while pending, so no refund is necessary.
    // Update status in WalletTransaction to rejected
    await WalletTransaction.findOneAndUpdate(
      { referenceId: withdrawal._id.toString() },
      { status: 'rejected' }
    );

    res.json({
      success: true,
      message: 'Withdrawal request rejected. No beans deducted from user.',
      data: withdrawal,
    });
  } catch (error: any) {
    console.error('Error rejecting withdrawal:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reject withdrawal',
      error: error.message,
    });
  }
};

/**
 * USER / ANY ROLE: Get user's own withdrawal history
 * GET /api/withdrawals/my
 */
export const getMyWithdrawals = async (req: any, res: Response): Promise<void> => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const withdrawals = await Withdrawal.find({ userId }).sort({ createdAt: -1 });

    res.json({
      success: true,
      data: withdrawals,
    });
  } catch (error: any) {
    console.error('Error fetching my withdrawals:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch withdrawal history',
      error: error.message,
    });
  }
};

/**
 * ANY ROLE: Create Withdrawal Request (Host, Agency, BD, BDM, User)
 * POST /api/withdrawals
 */
export const createWithdrawal = async (req: any, res: Response): Promise<void> => {
  try {
    const authUserId = req.user?.id || req.user?._id;
    const {
      userId,
      userName,
      userEmail,
      userPhone,
      userAvatar,
      userRole,
      amount,
      currency = 'BDT',
      diamonds,
      paymentMethod,
      accountName,
      accountNumber,
      bankName,
      routingNumber,
      swiftCode,
      walletAddress,
      adminNote,
    } = req.body;

    const targetUserId = authUserId || userId;
    let userDoc: any = null;

    if (targetUserId) {
      userDoc = await User.findById(targetUserId);
    }

    const finalUserName = (userDoc?.fullName || userDoc?.username || userName || 'User').trim();
    const finalEmail = (userDoc?.email || userEmail || '').trim();
    const finalPhone = (userDoc?.phone || userPhone || '').trim();
    const finalAvatar = userDoc?.avatar || userAvatar || '';

    // Determine user role if not explicitly passed
    let determinedRole = userRole || 'User';
    if (!userRole && userDoc) {
      if (userDoc.isBDM) determinedRole = 'BDM';
      else if (userDoc.isBD) determinedRole = 'BD';
      else if (userDoc.isAgencyOwner) determinedRole = 'Agency';
      else if (userDoc.isHost || userDoc.isVerifiedHost) determinedRole = 'Host';
    }

    if (!amount || Number(amount) <= 0) {
      res.status(400).json({ success: false, message: 'Valid amount is required' });
      return;
    }

    if (!paymentMethod || !paymentMethod.trim()) {
      res.status(400).json({ success: false, message: 'Payment method is required (e.g. bKash, Nagad, Bank, USDT)' });
      return;
    }

    if (!accountNumber || !accountNumber.trim()) {
      res.status(400).json({ success: false, message: 'Account number / wallet address is required' });
      return;
    }

    // The legacy conversion is denominated in USD; other currencies must
    // provide the bean amount instead of treating their fiat value as USD.
    if (String(currency).trim().toUpperCase() !== 'USD' && !(Number(diamonds) > 0)) {
      res.status(400).json({ success: false, message: 'Bean amount is required for non-USD withdrawals' });
      return;
    }
    const beansNeeded = Number(diamonds) || Math.round(Number(amount) * 1000);

    if (userDoc) {
      if ((userDoc.beans || 0) < beansNeeded) {
        res.status(400).json({
          success: false,
          message: `Insufficient beans balance. You have ${userDoc.beans || 0} beans, but this withdrawal requires ${beansNeeded} beans.`,
        });
        return;
      }

      // Note: Beans are NOT deducted while withdrawal is pending.
      // They are only deducted once an admin accepts the payout.
    }

    const newWithdrawal = new Withdrawal({
      userId: userDoc?._id || targetUserId,
      userName: finalUserName,
      userEmail: finalEmail,
      userPhone: finalPhone,
      userAvatar: finalAvatar,
      userRole: determinedRole,
      amount: Number(amount),
      currency: currency.trim().toUpperCase(),
      diamonds: beansNeeded,
      paymentMethod: paymentMethod.trim(),
      accountName: (accountName || finalUserName).trim(),
      accountNumber: accountNumber.trim(),
      bankName: bankName?.trim() || '',
      routingNumber: routingNumber?.trim() || '',
      swiftCode: swiftCode?.trim() || '',
      walletAddress: walletAddress?.trim() || '',
      status: 'pending',
      adminNote: adminNote?.trim() || '',
    });

    await newWithdrawal.save();

    // Create a pending WalletTransaction for record
    if (userDoc) {
      await WalletTransaction.create({
        userId: userDoc._id,
        userNumericId: String(userDoc.userId || userDoc._id),
        userName: finalUserName,
        walletType: 'bean',
        transactionType: 'withdrawal',
        amount: beansNeeded,
        isCredit: false,
        balanceBefore: userDoc.beans,
        balanceAfter: userDoc.beans,
        status: 'pending',
        description: `Withdrawal request of $${amount} (${beansNeeded} beans) via ${paymentMethod}`,
        referenceModel: 'Withdrawal',
        referenceId: newWithdrawal._id,
      });
    }

    res.status(201).json({
      success: true,
      message: 'Withdrawal request submitted successfully! Admin will review and process your payment.',
      data: newWithdrawal,
      remainingBeans: userDoc ? userDoc.beans : undefined,
    });
  } catch (error: any) {
    console.error('Error creating withdrawal:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create withdrawal',
      error: error.message,
    });
  }
};

export const deleteWithdrawal = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const withdrawal = await Withdrawal.findByIdAndDelete(id);

    if (!withdrawal) {
      res.status(404).json({ success: false, message: 'Withdrawal not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Withdrawal record deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting withdrawal:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete withdrawal',
      error: error.message,
    });
  }
};
