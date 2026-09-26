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

const router = Router();

// Gift Categories routes
router.get('/gift-categories', getGiftCategories);
router.get('/categories', getGiftCategories);
router.get('/gift-categories/:id', getGiftCategoryById);
router.get('/categories/:id', getGiftCategoryById);
router.post('/gift-categories', createGiftCategory);
router.post('/categories', createGiftCategory);
router.put('/gift-categories/:id', updateGiftCategory);
router.put('/categories/:id', updateGiftCategory);
router.delete('/gift-categories/:id', deleteGiftCategory);
router.delete('/categories/:id', deleteGiftCategory);

// Gifts routes
router.get('/gifts', getGifts);
router.get('/', getGifts);
router.get('/gifts/:id', getGiftById);
router.post('/gifts', createGift);
router.post('/', createGift);
router.put('/gifts/:id', updateGift);
router.put('/:id', updateGift);
router.delete('/gifts/:id', deleteGift);
router.delete('/:id', deleteGift);

// Reactions routes
router.get('/reactions', getReactions);
router.get('/reactions/:id', getReactionById);
router.post('/reactions', createReaction);
router.put('/reactions/:id', updateReaction);
router.delete('/reactions/:id', deleteReaction);

// Suggested messages routes
router.get('/suggested-messages', getSuggestedMessages);
router.get('/suggested-messages/:id', getSuggestedMessageById);
router.post('/suggested-messages', createSuggestedMessage);
router.put('/suggested-messages/:id', updateSuggestedMessage);
router.delete('/suggested-messages/:id', deleteSuggestedMessage);

export default router;
