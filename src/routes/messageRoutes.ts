import { Router } from 'express';
import {
  getConversations,
  getOnlineFriendsAndStreamers,
  getMessages,
  sendMessage,
  markAsRead,
} from '../controllers/messageController';

const router = Router();

router.get('/conversations', getConversations);
router.get('/online-friends', getOnlineFriendsAndStreamers);
router.get('/:conversationId', getMessages);
router.post('/send', sendMessage);
router.post('/:conversationId/read', markAsRead);

export default router;

