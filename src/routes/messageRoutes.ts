import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import {
  getConversations,
  getHomeCounters,
  getOnlineFriendsAndStreamers,
  getMessages,
  sendMessage,
  markAsRead,
  markAllAsRead,
  clearChat,
  toggleMuteConversation,
  getConversationStatus,
} from '../controllers/messageController';

const router = Router();

router.get('/conversations', authMiddleware as any, getConversations);
router.get('/home-counters', authMiddleware as any, getHomeCounters);
router.get('/online-friends', authMiddleware as any, getOnlineFriendsAndStreamers);
router.get('/:conversationId/status', authMiddleware as any, getConversationStatus);
router.get('/:conversationId', authMiddleware as any, getMessages);
router.post('/send', authMiddleware as any, sendMessage);
router.post('/read-all', authMiddleware as any, markAllAsRead);
router.post('/:conversationId/read', authMiddleware as any, markAsRead);
router.post('/:conversationId/clear', authMiddleware as any, clearChat);
router.post('/:conversationId/mute', authMiddleware as any, toggleMuteConversation);

export default router;

