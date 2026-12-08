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

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Gift Categories routes
router.get('/gift-categories', getGiftCategories);
router.get('/categories', getGiftCategories);
router.get('/gift-categories/:id', getGiftCategoryById);
router.get('/categories/:id', getGiftCategoryById);
router.post('/gift-categories', authMiddleware as any, adminOnly as any, createGiftCategory);
router.post('/categories', authMiddleware as any, adminOnly as any, createGiftCategory);
router.put('/gift-categories/:id', authMiddleware as any, adminOnly as any, updateGiftCategory);
router.put('/categories/:id', authMiddleware as any, adminOnly as any, updateGiftCategory);
router.delete('/gift-categories/:id', authMiddleware as any, adminOnly as any, deleteGiftCategory);
router.delete('/categories/:id', authMiddleware as any, adminOnly as any, deleteGiftCategory);

// Gifts routes
router.get('/gifts', getGifts);
router.get('/', getGifts);
router.get('/gifts/:id', getGiftById);
router.post('/gifts', authMiddleware as any, adminOnly as any, createGift);
router.post('/', authMiddleware as any, adminOnly as any, createGift);
router.put('/gifts/:id', authMiddleware as any, adminOnly as any, updateGift);
router.put('/:id', authMiddleware as any, adminOnly as any, updateGift);
router.delete('/gifts/:id', authMiddleware as any, adminOnly as any, deleteGift);
router.delete('/:id', authMiddleware as any, adminOnly as any, deleteGift);

// Reactions routes
router.get('/reactions', getReactions);
router.get('/reactions/:id', getReactionById);
router.post('/reactions', authMiddleware as any, adminOnly as any, createReaction);
router.put('/reactions/:id', authMiddleware as any, adminOnly as any, updateReaction);
router.delete('/reactions/:id', authMiddleware as any, adminOnly as any, deleteReaction);

// Suggested messages routes
router.get('/suggested-messages', getSuggestedMessages);
router.get('/suggested-messages/:id', getSuggestedMessageById);
router.post('/suggested-messages', authMiddleware as any, adminOnly as any, createSuggestedMessage);
router.put('/suggested-messages/:id', authMiddleware as any, adminOnly as any, updateSuggestedMessage);
router.delete('/suggested-messages/:id', authMiddleware as any, adminOnly as any, deleteSuggestedMessage);

export default router;
