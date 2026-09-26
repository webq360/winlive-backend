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
      total: withdrawals.length,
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
    const totalRequests = await Withdrawal.countDocuments();
    const pendingRequests = await Withdrawal.countDocuments({ status: 'pending' });
    const acceptedRequests = await Withdrawal.countDocuments({ status: 'accepted' });
    const cancelledRequests = await Withdrawal.countDocuments({
      status: { $in: ['rejected', 'cancelled'] },
    });

    const amountAgg = await Withdrawal.aggregate([
      {
        $group: {
          _id: '$status',
          totalAmount: { $sum: '$amount' },
          totalDiamonds: { $sum: '$diamonds' },
          count: { $sum: 1 },
        },
      },
    ]);

    let totalAmountWithdrawn = 0;
    let pendingAmount = 0;

    amountAgg.forEach((item) => {
      if (item._id === 'accepted') totalAmountWithdrawn = item.totalAmount;
      if (item._id === 'pending') pendingAmount = item.totalAmount;
    });

    res.json({
      success: true,
      data: {
        totalRequests,
        pendingRequests,
        acceptedRequests,
        cancelledRequests,
        totalAmountWithdrawn,
        pendingAmount,
        breakdown: amountAgg,
      },
    });
  } catch (error: any) {
    console.error('Error fetching withdrawal stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch statistics',
      error: error.message,
    });
  }
};

export const getWithdrawalById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const withdrawal = await Withdrawal.findById(id);

    if (!withdrawal) {
      res.status(404).json({ success: false, message: 'Withdrawal request not found' });
      return;
    }

    res.json({ success: true, data: withdrawal });
  } catch (error: any) {
    console.error('Error fetching withdrawal by ID:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch withdrawal details',
      error: error.message,
    });
  }
};

export const acceptWithdrawal = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { transactionId, adminNote, processedBy } = req.body;

    const withdrawal = await Withdrawal.findById(id);
    if (!withdrawal) {
      res.status(404).json({ success: false, message: 'Withdrawal request not found' });
      return;
    }

    if (withdrawal.status === 'accepted') {
      res.status(400).json({ success: false, message: 'Withdrawal request is already accepted' });
      return;
    }

    withdrawal.status = 'accepted';
    withdrawal.transactionId = transactionId?.trim() || `TXN-WDL-${Date.now()}`;
    withdrawal.adminNote = adminNote?.trim() || withdrawal.adminNote || 'Payout approved and transferred.';
    withdrawal.processedAt = new Date();
    if (processedBy) withdrawal.processedBy = processedBy;

    await withdrawal.save();

    // Update status in WalletTransaction
    await WalletTransaction.findOneAndUpdate(
      { referenceId: withdrawal._id.toString() },
      { status: 'completed' }
    );

    res.json({
      success: true,
      message: 'Withdrawal request accepted successfully',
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

    const previousStatus = withdrawal.status;
    withdrawal.status = 'rejected';
    withdrawal.rejectionReason = rejectionReason?.trim() || 'Invalid payment credentials or suspicious activity';
    if (adminNote) withdrawal.adminNote = adminNote.trim();
    withdrawal.processedAt = new Date();
    if (processedBy) withdrawal.processedBy = processedBy;

    await withdrawal.save();

    // Refund beans to user if it was pending and hasn't been refunded yet
    if (previousStatus === 'pending') {
      const beansToRefund = withdrawal.diamonds || Math.round(withdrawal.amount * 1000);
      if (withdrawal.userId) {
        await User.findByIdAndUpdate(withdrawal.userId, {
          $inc: { beans: beansToRefund },
        });
      }

      // Update status in WalletTransaction
      await WalletTransaction.findOneAndUpdate(
        { referenceId: withdrawal._id.toString() },
        { status: 'rejected' }
      );
    }

    res.json({
      success: true,
      message: 'Withdrawal request rejected and beans refunded to user',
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

export const createWithdrawal = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      userName,
      userEmail,
      userPhone,
      userAvatar,
      userRole = 'Host',
      amount,
      currency = 'USD',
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

    if (!userName || !userName.trim()) {
      res.status(400).json({ success: false, message: 'User name is required' });
      return;
    }

    if (!amount || Number(amount) <= 0) {
      res.status(400).json({ success: false, message: 'Valid amount is required' });
      return;
    }

    if (!paymentMethod || !paymentMethod.trim()) {
      res.status(400).json({ success: false, message: 'Payment method is required' });
      return;
    }

    if (!accountNumber || !accountNumber.trim()) {
      res.status(400).json({ success: false, message: 'Account number / wallet is required' });
      return;
    }

    const newWithdrawal = new Withdrawal({
      userName: userName.trim(),
      userEmail: userEmail?.trim() || '',
      userPhone: userPhone?.trim() || '',
      userAvatar: userAvatar?.trim() || '',
      userRole,
      amount: Number(amount),
      currency: currency.trim().toUpperCase(),
      diamonds: Number(diamonds) || Math.round(Number(amount) * 100),
      paymentMethod: paymentMethod.trim(),
      accountName: (accountName || userName).trim(),
      accountNumber: accountNumber.trim(),
      bankName: bankName?.trim() || '',
      routingNumber: routingNumber?.trim() || '',
      swiftCode: swiftCode?.trim() || '',
      walletAddress: walletAddress?.trim() || '',
      status: 'pending',
      adminNote: adminNote?.trim() || '',
    });

    await newWithdrawal.save();

    res.status(201).json({
      success: true,
      message: 'Withdrawal request created successfully',
      data: newWithdrawal,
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
