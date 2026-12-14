import { Router } from 'express';
import {
  getGiftCategories,
  getGiftCategoryById,
  createGiftCategory,
  updateGiftCategory,
  deleteGiftCategory,
  getGifts,
  getGiftById,
  createGift,
  updateGift,
  deleteGift,
  getReactions,
  getReactionById,
  createReaction,
  updateReaction,
  deleteReaction,
  getSuggestedMessages,
  getSuggestedMessageById,
  createSuggestedMessage,
  updateSuggestedMessage,
  deleteSuggestedMessage,
} from '../controllers/engagementController';

import { authMiddleware, adminOrEmployeePermission } from '../middleware/auth';

const router = Router();

// Gift Categories routes
router.get('/employee/gift-categories', authMiddleware, adminOrEmployeePermission('category', 'view'), getGiftCategories);
router.get('/gift-categories', getGiftCategories);
router.get('/categories', getGiftCategories);
router.get('/gift-categories/:id', getGiftCategoryById);
router.get('/categories/:id', getGiftCategoryById);
router.post('/gift-categories', authMiddleware, adminOrEmployeePermission('category', 'create'), createGiftCategory);
router.post('/categories', authMiddleware, adminOrEmployeePermission('category', 'create'), createGiftCategory);
router.put('/gift-categories/:id', authMiddleware, adminOrEmployeePermission('category', 'edit'), updateGiftCategory);
router.put('/categories/:id', authMiddleware, adminOrEmployeePermission('category', 'edit'), updateGiftCategory);
router.delete('/gift-categories/:id', authMiddleware, adminOrEmployeePermission('category', 'delete'), deleteGiftCategory);
router.delete('/categories/:id', authMiddleware, adminOrEmployeePermission('category', 'delete'), deleteGiftCategory);

// Gifts routes
router.get('/employee/gifts', authMiddleware, adminOrEmployeePermission('giftItem', 'view'), getGifts);
router.get('/gifts', getGifts);
router.get('/', getGifts);
router.get('/gifts/:id', getGiftById);
router.post('/gifts', authMiddleware, adminOrEmployeePermission('giftItem', 'create'), createGift);
router.post('/', authMiddleware, adminOrEmployeePermission('giftItem', 'create'), createGift);
router.put('/gifts/:id', authMiddleware, adminOrEmployeePermission('giftItem', 'edit'), updateGift);
router.put('/:id', authMiddleware, adminOrEmployeePermission('giftItem', 'edit'), updateGift);
router.delete('/gifts/:id', authMiddleware, adminOrEmployeePermission('giftItem', 'delete'), deleteGift);
router.delete('/:id', authMiddleware, adminOrEmployeePermission('giftItem', 'delete'), deleteGift);

// Reactions routes
router.get('/employee/reactions', authMiddleware, adminOrEmployeePermission('reaction', 'view'), getReactions);
router.get('/reactions', getReactions);
router.get('/reactions/:id', getReactionById);
router.post('/reactions', authMiddleware, adminOrEmployeePermission('reaction', 'create'), createReaction);
router.put('/reactions/:id', authMiddleware, adminOrEmployeePermission('reaction', 'edit'), updateReaction);
router.delete('/reactions/:id', authMiddleware, adminOrEmployeePermission('reaction', 'delete'), deleteReaction);

// Suggested messages routes
router.get('/employee/suggested-messages', authMiddleware, adminOrEmployeePermission('suggestedMessage', 'view'), getSuggestedMessages);
router.get('/suggested-messages', getSuggestedMessages);
router.get('/suggested-messages/:id', getSuggestedMessageById);
router.post('/suggested-messages', authMiddleware, adminOrEmployeePermission('suggestedMessage', 'create'), createSuggestedMessage);
router.put('/suggested-messages/:id', authMiddleware, adminOrEmployeePermission('suggestedMessage', 'edit'), updateSuggestedMessage);
router.delete('/suggested-messages/:id', authMiddleware, adminOrEmployeePermission('suggestedMessage', 'delete'), deleteSuggestedMessage);

export default router;
