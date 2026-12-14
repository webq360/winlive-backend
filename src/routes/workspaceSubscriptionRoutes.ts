import { Router, type Request, type Response, type NextFunction } from 'express';
import mongoose from 'mongoose';
import WorkspaceSubscription from '../models/WorkspaceSubscription';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    return res.json({ success: true, data: await WorkspaceSubscription.find().sort({ domain: 1, plan: 1 }).lean() });
  } catch (error) {
    return next(error);
  }
});

router.post('/', save);
router.put('/:id', save);

async function save(req: Request, res: Response, next: NextFunction) {
  const { id } = req.params;
  const { domain, plan, provider, status, purchasedSeats, assignedSeats, cost, currency, cadence, payment, renewalDate, notes, updatedAt } = req.body ?? {};
  const fields = { domain, plan, provider, status, currency, cadence, payment, renewalDate, notes };
  const revision = new Date(typeof updatedAt === 'string' ? updatedAt : '');
  if (
    (id && (!mongoose.isObjectIdOrHexString(id) || !Number.isFinite(revision.getTime()))) ||
    Object.values(fields).some(value => typeof value !== 'string') ||
    !Number.isSafeInteger(purchasedSeats) || !Number.isSafeInteger(assignedSeats) ||
    purchasedSeats < 0 || assignedSeats < 0 || assignedSeats > purchasedSeats ||
    typeof cost !== 'number' || !Number.isFinite(cost)
  ) return res.status(400).json({ success: false, message: 'Enter valid subscription details. Assigned seats cannot exceed purchased seats.' });

  try {
    const payload = { ...fields, purchasedSeats, assignedSeats, cost };
    const subscription = id
      ? await WorkspaceSubscription.findOneAndUpdate({ _id: id, updatedAt: revision }, payload, { new: true, runValidators: true })
      : await WorkspaceSubscription.create(payload);
    if (!subscription) return res.status(409).json({ success: false, message: 'The subscription changed. Refresh and try again.' });
    return res.status(id ? 200 : 201).json({ success: true, data: subscription });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ success: false, message: 'Check the domain, subscription details and renewal date.' });
    }
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ success: false, message: 'This domain already has a subscription for that plan.' });
    }
    return next(error);
  }
}

export default router;
