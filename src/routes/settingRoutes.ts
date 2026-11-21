import { Router } from 'express';
import { getSettings, getEconomySettings, updateSettings } from '../controllers/settingController';

const router = Router();

// Public endpoints for apps & frontend
router.get('/economy', getEconomySettings);
router.get('/', getSettings);
router.put('/', updateSettings);
router.post('/', updateSettings);

export default router;
