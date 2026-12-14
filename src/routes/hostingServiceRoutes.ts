import { Router, type Request, type Response, type NextFunction } from 'express';
import mongoose from 'mongoose';
import HostingService, { ProviderService } from '../models/HostingService';

const router = Router();
const categories = new Set(['domains', 'ai', 'database', 'storage', 'firebase', 'messaging', 'payments', 'monitoring', 'app-stores', 'tools', 'other']);

router.get(['/', '/category/:category'], async (req, res, next) => {
  const { category } = req.params;
  if (category && !categories.has(category)) return res.status(404).json({ success: false, message: 'Unknown service category.' });
  try {
    const services = category
      ? await ProviderService.find({ category }).sort({ name: 1 }).lean()
      : await HostingService.find().sort({ name: 1 }).lean();
    return res.json({ success: true, data: services });
  } catch (error) {
    return next(error);
  }
});

router.post('/', save);
router.put('/:id', save);
router.post('/category/:category', save);
router.put('/category/:category/:id', save);

async function save(req: Request, res: Response, next: NextFunction) {
  const { id, category } = req.params;
  if (category && !categories.has(category)) return res.status(404).json({ success: false, message: 'Unknown service category.' });
  const { name, provider, type, environment, region, endpoint, detail, status, cadence, currency, cost, payment, renewalDate, notes, updatedAt } = req.body ?? {};
  const fields = { name, provider, type, environment, region, endpoint, status, cadence, currency, payment, renewalDate, notes };
  const revision = new Date(typeof updatedAt === 'string' ? updatedAt : '');
  if (
    (id && (!mongoose.isObjectIdOrHexString(id) || !Number.isFinite(revision.getTime()))) ||
    (category && typeof detail !== 'string') ||
    Object.values(fields).some(value => typeof value !== 'string') ||
    typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0 || cost > Number.MAX_SAFE_INTEGER
  ) {
    return res.status(400).json({ success: false, message: 'Enter valid service details.' });
  }
  try {
    const updateOptions = { new: true, runValidators: true };
    const record = category
      ? id
        ? await ProviderService.findOneAndUpdate({ _id: id, category, updatedAt: revision }, { ...fields, cost, detail }, updateOptions)
        : await ProviderService.create({ ...fields, cost, detail, category })
      : id
        ? await HostingService.findOneAndUpdate({ _id: id, updatedAt: revision }, { ...fields, cost }, updateOptions)
        : await HostingService.create({ ...fields, cost });
    if (!record) return res.status(409).json({ success: false, message: 'The service changed. Refresh and try again.' });
    return res.status(id ? 200 : 201).json({ success: true, data: record });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ success: false, message: 'Check the service details and renewal date.' });
    }
    return next(error);
  }
}

export default router;
