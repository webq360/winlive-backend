import { Router } from 'express';
import {
  getConversations,
  getOnlineFriendsAndStreamers,
  getMessages,
  sendMessage,
  markAsRead,
  clearChat,
  toggleMuteConversation,
  getConversationStatus,
} from '../controllers/messageController';

const router = Router();

router.get('/conversations', getConversations);
router.get('/online-friends', getOnlineFriendsAndStreamers);
router.get('/:conversationId/status', getConversationStatus);
router.get('/:conversationId', getMessages);
router.post('/send', sendMessage);
router.post('/:conversationId/read', markAsRead);
router.post('/:conversationId/clear', clearChat);
router.post('/:conversationId/mute', toggleMuteConversation);

export default router;

