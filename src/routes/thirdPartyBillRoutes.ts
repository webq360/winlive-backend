import { Router } from 'express';
import mongoose from 'mongoose';
import { adminOnly, authMiddleware } from '../middleware/auth';
import ThirdPartyBill from '../models/ThirdPartyBill';
import agoraAccountRoutes from './agoraAccountRoutes';
import hostingServiceRoutes from './hostingServiceRoutes';
import cloudinaryAccountRoutes from './cloudinaryAccountRoutes';
import workspaceSubscriptionRoutes from './workspaceSubscriptionRoutes';
import gameVendorContractRoutes from './gameVendorContractRoutes';

const router = Router();
router.use(authMiddleware, adminOnly);
router.use('/agora-accounts', agoraAccountRoutes);
router.use('/hosting-services', hostingServiceRoutes);
router.use('/cloudinary-accounts', cloudinaryAccountRoutes);
router.use('/workspace-subscriptions', workspaceSubscriptionRoutes);
router.use('/game-vendor-contracts', gameVendorContractRoutes);

router.get('/', async (_req, res, next) => {
  try {
    const bills = await ThirdPartyBill.find().sort({ dueDate: 1, _id: 1 }).lean();
    res.json({ success: true, data: bills });
  } catch (error) {
    next(error);
  }
});

router.post('/', saveBill);
router.put('/:id', saveBill);

async function saveBill(req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) {
  const { id } = req.params;
  const { category, provider, description, amount, currency, dueDate, frequency, status, reference, notes } = req.body ?? {};
  const parsedDate = new Date(typeof dueDate === 'string' ? dueDate : '');
  if (
    (id && !mongoose.isObjectIdOrHexString(id)) ||
    typeof amount !== 'number' || !Number.isFinite(amount) ||
    typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
    !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dueDate ||
    [category, provider, description, currency, frequency, status, reference, notes].some(value => typeof value !== 'string')
  ) {
    return res.status(400).json({ success: false, message: 'Enter valid billing details.' });
  }

  const fields = { category, provider, description, amount, currency, dueDate, frequency, status, reference, notes };
  try {
    const bill = id
      ? await ThirdPartyBill.findByIdAndUpdate(id, fields, { new: true, runValidators: true })
      : await ThirdPartyBill.create(fields);
    if (!bill) return res.status(404).json({ success: false, message: 'Bill not found.' });
    return res.status(id ? 200 : 201).json({ success: true, data: bill });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ success: false, message: 'Check the bill fields and try again.' });
    }
    return next(error);
  }
}

export default router;
