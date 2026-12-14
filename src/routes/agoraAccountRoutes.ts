import { Router } from 'express';
import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import AgoraAccount from '../models/AgoraAccount';
import AgoraPayment from '../models/AgoraPayment';
import { payStationConfig, payStationRequest, PayStationError } from '../services/paystation';

const router = Router();
const currency = 'BDT';
const minimumMinutes = 10_000;
const poishaPerMinute = 8;

router.get('/', async (_req, res, next) => {
  try {
    res.json({ success: true, data: await AgoraAccount.find().sort({ name: 1 }).lean() });
  } catch (error) {
    next(error);
  }
});

router.get('/payments/pending', async (_req, res, next) => {
  try {
    const payments = await AgoraPayment.find({ transactionId: { $exists: true }, creditedAt: { $exists: false } })
      .select('invoice accountName purchased cost -_id').sort({ createdAt: -1 }).lean();
    return res.json({ success: true, data: payments });
  } catch (error) {
    return next(error);
  }
});

router.post('/minutes', async (req, res, next) => {
  const { id, name, purchased, payerName, payerPhone, payerEmail } = req.body ?? {};
  if (!Number.isSafeInteger(purchased) || purchased < minimumMinutes || !Number.isSafeInteger(purchased * poishaPerMinute)) {
    return res.status(400).json({ success: false, message: 'Enter a supported whole number of minutes, starting at 10,000.' });
  }
  if (purchased % 25 !== 0) {
    return res.status(400).json({ success: false, message: 'Choose minutes in steps of 25 for a whole-taka PayStation payment.' });
  }
  if (
    id === undefined
      ? typeof name !== 'string' || !name.trim() || name.trim().length > 120
      : !mongoose.isObjectIdOrHexString(id)
  ) {
    return res.status(400).json({ success: false, message: 'Enter an account name or select an existing account.' });
  }
  if (typeof payerName !== 'string' || !payerName.trim() || payerName.length > 120 ||
      typeof payerPhone !== 'string' || !/^(?:\+?88)?01\d{9}$/.test(payerPhone) ||
      typeof payerEmail !== 'string' || payerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail)) {
    return res.status(400).json({ success: false, message: 'Enter the payer’s name, Bangladesh mobile number and email.' });
  }
  try {
    const { origin, frontend, merchantId, password } = payStationConfig();
    const account = id ? await AgoraAccount.findOne({ _id: id, currency }).lean() : null;
    if (id && !account) return res.status(404).json({ success: false, message: 'BDT Agora account not found.' });
    const accountName = account?.name ?? name.trim();
    if (!id && await AgoraAccount.exists({ name: accountName })) {
      return res.status(409).json({ success: false, message: 'This account exists. Select it under Old if it uses BDT.' });
    }
    const cost = purchased * poishaPerMinute / 100;
    const invoice = String(randomInt(10_000_000_000_000, 100_000_000_000_000));
    const callback = new URL('/server-management/agora', frontend);
    callback.searchParams.set('agoraPayment', invoice);
    await AgoraPayment.create({ invoice, accountId: account?._id, accountName, purchased, cost });
    const checkout = await payStationRequest<{ status_code?: string; invoice_number?: string; payment_url?: string }>('/initiate-payment', {
      merchantId, password, invoice_number: invoice, currency, payment_amount: String(cost), pay_with_charge: '0',
      cust_name: payerName.trim(), cust_phone: payerPhone, cust_email: payerEmail,
      callback_url: callback.href, checkout_items: `Agora ${purchased} minutes`,
    });
    const url = checkout.payment_url && URL.canParse(checkout.payment_url) ? new URL(checkout.payment_url) : null;
    if (String(checkout.status_code) !== '200' || String(checkout.invoice_number) !== invoice || url?.origin !== origin || url.username || url.password) {
      throw new PayStationError('PayStation did not return a valid checkout link.');
    }
    return res.status(201).json({ success: true, data: { invoice, checkoutUrl: url.href } });
  } catch (error) {
    if (error instanceof PayStationError) return res.status(502).json({ success: false, message: error.message });
    return next(error);
  }
});

router.post(['/minutes/:invoice/verify', '/minutes/:invoice/approve'], async (req, res, next) => {
  if (!/^\d{14}$/.test(req.params.invoice)) {
    return res.status(400).json({ success: false, message: 'Invalid Agora invoice.' });
  }
  try {
    const order = await AgoraPayment.findOne({ invoice: req.params.invoice });
    if (!order) return res.status(404).json({ success: false, message: 'Agora invoice not found.' });
    if (order.creditedAt) return res.json({ success: true, data: { status: 'paid' } });

    const result = await payStationRequest<{
      status_code?: string;
      data?: { invoice_number?: string; trx_status?: string; trx_id?: string; payment_amount?: string | number };
    }>('/transaction-status', { invoice_number: order.invoice });
    const transaction = result.data;
    if (String(result.status_code) !== '200' || String(transaction?.invoice_number) !== order.invoice) {
      return res.json({ success: true, data: { status: 'pending' } });
    }
    const status = transaction?.trx_status?.toLowerCase();
    if (status !== 'success') {
      return res.json({ success: true, data: { status: status === 'failed' || status === 'refund' ? 'failed' : 'pending' } });
    }
    const transactionId = transaction?.trx_id;
    if (!transactionId || Number(transaction.payment_amount) !== order.cost) {
      return res.status(409).json({ success: false, message: 'PayStation payment details do not match the invoice.' });
    }

    const claimed = await AgoraPayment.updateOne(
      { _id: order._id, $or: [{ transactionId: { $exists: false } }, { transactionId }] },
      { $set: { transactionId } },
    );
    if (!claimed.matchedCount) {
      return res.status(409).json({ success: false, message: 'The invoice already has a different transaction.' });
    }
    if (!req.path.endsWith('/approve')) {
      return res.json({ success: true, data: { status: 'pending_review' } });
    }
    const accountFilter = order.accountId ? { _id: order.accountId, currency } : { name: order.accountName, currency };
    if (!order.accountId) {
      try {
        await AgoraAccount.updateOne(accountFilter, { $setOnInsert: { name: order.accountName, currency } }, { upsert: true });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000 || !await AgoraAccount.exists(accountFilter)) throw error;
      }
    }
    // Record the invoice in the same atomic update as the credit so retries cannot add it twice.
    const credited = await AgoraAccount.updateOne(
      { ...accountFilter, appliedPaymentInvoices: { $ne: order.invoice } },
      { $inc: { purchased: order.purchased, cost: order.cost, paid: order.cost }, $addToSet: { appliedPaymentInvoices: order.invoice } },
    );
    if (!credited.matchedCount && !await AgoraAccount.exists({ ...accountFilter, appliedPaymentInvoices: order.invoice })) {
      return res.status(409).json({ success: false, message: 'Payment verified but the Agora account could not be updated.' });
    }
    await AgoraPayment.updateOne({ _id: order._id }, { $set: { creditedAt: new Date() } });
    return res.json({ success: true, data: { status: 'paid' } });
  } catch (error) {
    if (error instanceof PayStationError) return res.status(502).json({ success: false, message: error.message });
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ success: false, message: 'This payment conflicts with an existing invoice or account.' });
    }
    return next(error);
  }
});

router.patch('/:id', async (req, res, next) => {
  const { used, paid, active, updatedAt } = req.body ?? {};
  const revision = new Date(typeof updatedAt === 'string' ? updatedAt : '');
  if (!mongoose.isObjectIdOrHexString(req.params.id) ||
      !Number.isSafeInteger(used) || used < 0 || !validNumber(paid) || typeof active !== 'boolean' ||
      !Number.isFinite(revision.getTime())) {
    return res.status(400).json({ success: false, message: 'Enter valid usage and payment details.' });
  }
  try {
    const account = await AgoraAccount.findOneAndUpdate(
      { _id: req.params.id, updatedAt: revision, cost: { $gte: paid } },
      { $set: { used, paid, active } },
      { new: true },
    );
    if (!account) {
      return res.status(409).json({ success: false, message: 'The account changed or the payment exceeds its total cost. Refresh and try again.' });
    }
    return res.json({ success: true, data: account });
  } catch (error) {
    return next(error);
  }
});

function validNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}

export default router;
