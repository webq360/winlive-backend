import { Router } from 'express';
import {
  getStoreItems,
  getStoreItemById,
  createStoreItem,
  updateStoreItem,
  deleteStoreItem,
  toggleStoreItemStatus,
  purchaseStoreItem,
} from '../controllers/storeController';
import { optionalAuth } from '../middleware/auth';

const router = Router();

// Store CRUD Endpoints
router.get('/items', getStoreItems);
router.get('/items/:id', getStoreItemById);
router.post('/items', createStoreItem);
router.put('/items/:id', updateStoreItem);
router.delete('/items/:id', deleteStoreItem);
router.patch('/items/:id/status', toggleStoreItemStatus);

// Purchase Endpoint
router.post('/purchase', optionalAuth, purchaseStoreItem);

export default router;
