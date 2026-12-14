import { Router, type Request, type Response, type NextFunction } from 'express';
import mongoose from 'mongoose';
import GameVendorContract from '../models/GameVendorContract';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    return res.json({ success: true, data: await GameVendorContract.find().sort({ gameName: 1, provider: 1 }).lean() });
  } catch (error) {
    return next(error);
  }
});

router.post('/', save);
router.put('/:id', save);

async function save(req: Request, res: Response, next: NextFunction) {
  const { id } = req.params;
  const { gameName, provider, licenseType, pricingModel, status, cost, currency, cadence, payment, renewalDate, notes, updatedAt } = req.body ?? {};
  const fields = { gameName, provider, licenseType, pricingModel, status, currency, cadence, payment, renewalDate, notes };
  const revision = new Date(typeof updatedAt === 'string' ? updatedAt : '');
  if (
    (id && (!mongoose.isObjectIdOrHexString(id) || !Number.isFinite(revision.getTime()))) ||
    Object.values(fields).some(value => typeof value !== 'string') ||
    typeof cost !== 'number' || !Number.isFinite(cost)
  ) return res.status(400).json({ success: false, message: 'Enter valid game vendor details.' });

  try {
    const payload = { ...fields, cost };
    const contract = id
      ? await GameVendorContract.findOneAndUpdate({ _id: id, updatedAt: revision }, payload, { new: true, runValidators: true })
      : await GameVendorContract.create(payload);
    if (!contract) return res.status(409).json({ success: false, message: 'The record changed. Refresh and try again.' });
    return res.status(id ? 200 : 201).json({ success: true, data: contract });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ success: false, message: 'Check game details, cost and renewal date.' });
    }
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ success: false, message: 'This game already has a record for that provider.' });
    }
    return next(error);
  }
}

export default router;
