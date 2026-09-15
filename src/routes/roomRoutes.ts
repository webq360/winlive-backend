import { Router } from 'express';
import {
  getRoomDetails,
  joinRoom,
  leaveRoom,
  toggleSeat,
  updateRoomSettings,
  sendRoomMessage,
  sendRoomGift,
  requestToSpeak,
  getRoomList,
  createRoomAdmin,
  updateRoomAdmin,
  deleteRoomAdmin,
  getRoomMusic,
  uploadRoomMusic,
  deleteRoomMusic,
} from '../controllers/roomController';
import { getAgoraToken } from '../controllers/agoraController';
import { optionalAuth } from '../middleware/auth';

const router = Router();

// Room routes
router.get('/', getRoomList);
router.post('/', createRoomAdmin);
router.get('/:roomId', getRoomDetails);
router.put('/:roomId', updateRoomAdmin);
router.patch('/:roomId', updateRoomAdmin);
router.delete('/:roomId', deleteRoomAdmin);
router.get('/:roomId/agora-token', optionalAuth as any, getAgoraToken);
router.post('/:roomId/join', optionalAuth as any, joinRoom);
router.post('/:roomId/leave', optionalAuth as any, leaveRoom);
router.post('/:roomId/seats/toggle', optionalAuth as any, toggleSeat);
router.patch('/:roomId/settings', optionalAuth as any, updateRoomSettings);
router.post('/:roomId/messages', optionalAuth as any, sendRoomMessage);
router.post('/:roomId/gifts', optionalAuth as any, sendRoomGift);
router.post('/:roomId/request-speak', optionalAuth as any, requestToSpeak);

// Background Music Playlist Routes
router.get('/:roomId/music', optionalAuth as any, getRoomMusic);
router.post('/:roomId/music', optionalAuth as any, uploadRoomMusic);
router.delete('/:roomId/music/:musicId', optionalAuth as any, deleteRoomMusic);

export default router;


