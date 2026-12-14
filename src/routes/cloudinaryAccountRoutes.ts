import { Router, type Request, type Response, type NextFunction } from 'express';
import mongoose from 'mongoose';
import CloudinaryAccount from '../models/CloudinaryAccount';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    return res.json({ success: true, data: await CloudinaryAccount.find().sort({ cloudName: 1 }).lean() });
  } catch (error) {
    return next(error);
  }
});

router.post('/', save);
router.put('/:id', save);

async function save(req: Request, res: Response, next: NextFunction) {
  const { id } = req.params;
  const { cloudName, plan, environment, status, creditsUsed, creditLimit, storageGb, bandwidthGb, transformations,
    cost, currency, cadence, payment, renewalDate, notes, updatedAt } = req.body ?? {};
  const text = { cloudName, plan, environment, status, currency, cadence, payment, renewalDate, notes };
  const numbers = { creditsUsed, creditLimit, storageGb, bandwidthGb, transformations, cost };
  const revision = new Date(typeof updatedAt === 'string' ? updatedAt : '');
  if (
    (id && (!mongoose.isObjectIdOrHexString(id) || !Number.isFinite(revision.getTime()))) ||
    Object.values(text).some(value => typeof value !== 'string') ||
    Object.values(numbers).some(value => typeof value !== 'number' || !Number.isFinite(value))
  ) return res.status(400).json({ success: false, message: 'Enter valid Cloudinary account details.' });

  try {
    const fields = { ...text, ...numbers };
    const account = id
      ? await CloudinaryAccount.findOneAndUpdate({ _id: id, updatedAt: revision }, fields, { new: true, runValidators: true })
      : await CloudinaryAccount.create(fields);
    if (!account) return res.status(409).json({ success: false, message: 'The account changed. Refresh and try again.' });
    return res.status(id ? 200 : 201).json({ success: true, data: account });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ success: false, message: 'Check account details, usage values and renewal date.' });
    }
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ success: false, message: 'This cloud name already exists.' });
    }
    return next(error);
  }
}

export default router;
