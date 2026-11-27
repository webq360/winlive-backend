import { Request, Response } from 'express';
import { PaymentMethod } from '../models/PaymentMethod';
import { Recharge } from '../models/Recharge';
import { Withdrawal } from '../models/Withdrawal';

// Helper to calculate live stats for a payment method
const enrichPaymentMethodWithStats = async (method: any, dateFilter?: { start?: Date; end?: Date }) => {
  const m = method.toObject ? method.toObject() : { ...method };

  const rechargeMatch: any = {
    $or: [
      { paymentMethod: { $regex: `^${m.name}$`, $options: 'i' } },
      { paymentAccount: m.accountNumber },
    ],
    status: 'completed',
  };

  const withdrawalMatch: any = {
    $or: [
      { paymentMethod: { $regex: `^${m.name}$`, $options: 'i' } },
      { accountNumber: m.accountNumber },
    ],
    status: 'accepted',
  };

  if (dateFilter?.start || dateFilter?.end) {
    rechargeMatch.createdAt = {};
    withdrawalMatch.createdAt = {};
    if (dateFilter.start) {
      rechargeMatch.createdAt.$gte = dateFilter.start;
      withdrawalMatch.createdAt.$gte = dateFilter.start;
    }
    if (dateFilter.end) {
      rechargeMatch.createdAt.$lte = dateFilter.end;
      withdrawalMatch.createdAt.$lte = dateFilter.end;
    }
  }

  const [receivedAgg, withdrawnAgg] = await Promise.all([
    Recharge.aggregate([
      { $match: rechargeMatch },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    Withdrawal.aggregate([
      { $match: withdrawalMatch },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
  ]);

  const received = receivedAgg.length > 0 ? Number(receivedAgg[0].total.toFixed(2)) : 0;
  const withdrawn = withdrawnAgg.length > 0 ? Number(withdrawnAgg[0].total.toFixed(2)) : 0;
  const balance = Number((received - withdrawn).toFixed(2));

  return {
    ...m,
    totalReceived: received,
    totalWithdrawn: withdrawn,
    currentBalance: balance,
  };
};

export const getAllPaymentMethods = async (req: Request, res: Response): Promise<void> => {
  try {
    const { country, walletType, status, search, startDate, endDate } = req.query;

    const filter: any = {};

    if (country && country !== 'all') {
      filter.$or = [
        { country: { $regex: `^${country}$`, $options: 'i' } },
        { countryCode: { $regex: `^${country}$`, $options: 'i' } },
      ];
    }

    if (walletType && walletType !== 'all') {
      filter.walletType = walletType;
    }

    if (status && status !== 'all') {
      filter.isActive = status === 'active';
    }

    if (search) {
      filter.$or = [
        { name: { $regex: search as string, $options: 'i' } },
        { accountNumber: { $regex: search as string, $options: 'i' } },
        { bankName: { $regex: search as string, $options: 'i' } },
        { country: { $regex: search as string, $options: 'i' } },
      ];
    }

    let methods = await PaymentMethod.find(filter).sort({ sortOrder: 1, createdAt: 1 });

    // Fallback if specific country has no custom methods configured yet
    if (methods.length === 0 && country && country !== 'all') {
      const fallbackFilter: any = {};
      if (status && status !== 'all') fallbackFilter.isActive = status === 'active';
      if (walletType && walletType !== 'all') fallbackFilter.walletType = walletType;
      methods = await PaymentMethod.find(fallbackFilter).sort({ sortOrder: 1, createdAt: 1 });
    }

    let dateFilter: { start?: Date; end?: Date } | undefined;
    if (startDate || endDate) {
      dateFilter = {};
      if (startDate) dateFilter.start = new Date(startDate as string);
      if (endDate) {
        const e = new Date(endDate as string);
        e.setHours(23, 59, 59, 999);
        dateFilter.end = e;
      }
    }

    const enriched = await Promise.all(methods.map((m) => enrichPaymentMethodWithStats(m, dateFilter)));

    res.json({
      success: true,
      total: enriched.length,
      data: enriched,
    });
  } catch (error: any) {
    console.error('Error fetching payment methods:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch payment methods',
      error: error.message,
    });
  }
};

export const getPaymentMethodById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const method = await PaymentMethod.findById(id);

    if (!method) {
      res.status(404).json({ success: false, message: 'Payment method not found' });
      return;
    }

    const enriched = await enrichPaymentMethodWithStats(method);

    res.json({
      success: true,
      data: enriched,
    });
  } catch (error: any) {
    console.error('Error fetching payment method by id:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch payment method',
      error: error.message,
    });
  }
};

export const getPaymentMethodStats = async (req: Request, res: Response): Promise<void> => {
  try {
    const { startDate, endDate, country } = req.query;

    const rechargeMatch: any = { status: 'completed' };
    const withdrawalMatch: any = { status: 'accepted' };

    if (startDate || endDate) {
      const dateQuery: any = {};
      if (startDate) dateQuery.$gte = new Date(startDate as string);
      if (endDate) {
        const e = new Date(endDate as string);
        e.setHours(23, 59, 59, 999);
        dateQuery.$lte = e;
      }
      rechargeMatch.createdAt = dateQuery;
      withdrawalMatch.createdAt = dateQuery;
    }

    const walletFilter: any = {};
    if (country && country !== 'all') {
      walletFilter.country = { $regex: `^${country}$`, $options: 'i' };
    }

    const [totalWallets, activeWallets, inactiveWallets, receivedAgg, withdrawnAgg, typeAgg] = await Promise.all([
      PaymentMethod.countDocuments(walletFilter),
      PaymentMethod.countDocuments({ ...walletFilter, isActive: true }),
      PaymentMethod.countDocuments({ ...walletFilter, isActive: false }),
      Recharge.aggregate([
        { $match: rechargeMatch },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Withdrawal.aggregate([
        { $match: withdrawalMatch },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      PaymentMethod.aggregate([
        { $match: walletFilter },
        { $group: { _id: '$walletType', count: { $sum: 1 } } },
      ]),
    ]);

    const totalReceived = receivedAgg.length > 0 ? Number(receivedAgg[0].total.toFixed(2)) : 0;
    const totalWithdrawn = withdrawnAgg.length > 0 ? Number(withdrawnAgg[0].total.toFixed(2)) : 0;
    const remainingBalance = Number((totalReceived - totalWithdrawn).toFixed(2));

    res.json({
      success: true,
      data: {
        totalWallets,
        activeWallets,
        inactiveWallets,
        totalReceived,
        totalWithdrawn,
        remainingBalance,
        byWalletType: typeAgg,
      },
    });
  } catch (error: any) {
    console.error('Error fetching payment method stats:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch statistics',
      error: error.message,
    });
  }
};

export const createPaymentMethod = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      country,
      countryCode = '',
      currency = 'BDT',
      walletType = 'mobile_banking',
      accountType = 'personal',
      accountNumber,
      accountHolderName = '',
      bankName = '',
      branchName = '',
      routingNumber = '',
      swiftCode = '',
      icon = '',
      instructions = '',
      isActive = true,
      isDefault = false,
      sortOrder = 0,
    } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Wallet name is required' });
      return;
    }

    if (!country || country.trim() === '') {
      res.status(400).json({ success: false, message: 'Country is required' });
      return;
    }

    if (!accountNumber || accountNumber.trim() === '') {
      res.status(400).json({ success: false, message: 'Account number is required' });
      return;
    }

    const newMethod = new PaymentMethod({
      name: name.trim(),
      country: country.trim(),
      countryCode: countryCode?.trim() || '',
      currency: (currency || 'BDT').trim().toUpperCase(),
      walletType: walletType === 'bank_transfer' ? 'bank_transfer' : 'mobile_banking',
      accountType: walletType === 'bank_transfer' ? 'bank' : (accountType || 'personal').trim().toLowerCase(),
      accountNumber: accountNumber.trim(),
      accountHolderName: accountHolderName?.trim() || '',
      bankName: bankName?.trim() || (walletType === 'bank_transfer' ? name.trim() : ''),
      branchName: branchName?.trim() || '',
      routingNumber: routingNumber?.trim() || '',
      swiftCode: swiftCode?.trim() || '',
      icon: icon?.trim() || '',
      instructions: instructions?.trim() || '',
      isActive: Boolean(isActive),
      isDefault: Boolean(isDefault),
      sortOrder: isNaN(Number(sortOrder)) ? 0 : Number(sortOrder),
      totalReceived: 0,
      totalWithdrawn: 0,
      currentBalance: 0,
    });

    await newMethod.save();

    res.status(201).json({
      success: true,
      message: 'Payment method created successfully',
      data: newMethod,
    });
  } catch (error: any) {
    console.error('Error creating payment method:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create payment method',
      error: error.message,
    });
  }
};

export const updatePaymentMethod = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      name,
      country,
      countryCode,
      currency,
      walletType,
      accountType,
      accountNumber,
      accountHolderName,
      bankName,
      branchName,
      routingNumber,
      swiftCode,
      icon,
      instructions,
      isActive,
      isDefault,
      sortOrder,
    } = req.body;

    const method = await PaymentMethod.findById(id);
    if (!method) {
      res.status(404).json({ success: false, message: 'Payment method not found' });
      return;
    }

    if (name !== undefined) method.name = name.trim();
    if (country !== undefined) method.country = country.trim();
    if (countryCode !== undefined) method.countryCode = countryCode.trim();
    if (currency !== undefined) method.currency = currency.trim().toUpperCase();
    if (walletType !== undefined) method.walletType = walletType === 'bank_transfer' ? 'bank_transfer' : 'mobile_banking';
    if (accountType !== undefined) method.accountType = accountType.trim().toLowerCase();
    if (accountNumber !== undefined) method.accountNumber = accountNumber.trim();
    if (accountHolderName !== undefined) method.accountHolderName = accountHolderName.trim();
    if (bankName !== undefined) method.bankName = bankName.trim();
    if (branchName !== undefined) method.branchName = branchName.trim();
    if (routingNumber !== undefined) method.routingNumber = routingNumber.trim();
    if (swiftCode !== undefined) method.swiftCode = swiftCode.trim();
    if (icon !== undefined) method.icon = icon.trim();
    if (instructions !== undefined) method.instructions = instructions.trim();
    if (isActive !== undefined) method.isActive = Boolean(isActive);
    if (isDefault !== undefined) method.isDefault = Boolean(isDefault);
    if (sortOrder !== undefined) method.sortOrder = isNaN(Number(sortOrder)) ? 0 : Number(sortOrder);

    await method.save();

    res.json({
      success: true,
      message: 'Payment method updated successfully',
      data: method,
    });
  } catch (error: any) {
    console.error('Error updating payment method:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update payment method',
      error: error.message,
    });
  }
};

export const togglePaymentMethodStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const method = await PaymentMethod.findById(id);

    if (!method) {
      res.status(404).json({ success: false, message: 'Payment method not found' });
      return;
    }

    method.isActive = !method.isActive;
    await method.save();

    res.json({
      success: true,
      message: `Payment method marked as ${method.isActive ? 'active' : 'inactive'}`,
      data: method,
    });
  } catch (error: any) {
    console.error('Error toggling payment method status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to toggle status',
      error: error.message,
    });
  }
};

export const deletePaymentMethod = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const method = await PaymentMethod.findByIdAndDelete(id);

    if (!method) {
      res.status(404).json({ success: false, message: 'Payment method not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Payment method deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting payment method:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete payment method',
      error: error.message,
    });
  }
};
