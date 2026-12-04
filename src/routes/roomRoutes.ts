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
  getRoomMusic,
  uploadRoomMusic,
  deleteRoomMusic,
  checkRoomEligibility,
  createRoom,
  deleteRoom,
  getAvailableCountries,
  cleanupDuplicateRooms,
  uploadRoomCoverImage,
  approveMicRequest,
  rejectMicRequest,
  getMicRequests,
  getWhitelist,
  addToWhitelist,
  removeFromWhitelist,
  getBlacklist,
  addToBlacklist,
  removeFromBlacklist,
  getRoomViewers,
  sendRedPacket,
  claimRedPacket,
  addRoomAdmin,
  removeRoomAdmin,
  getRoomAdmins,
  kickUserFromRoom,
  reportUserInRoom,
  clearRoomChat,
} from '../controllers/roomController';
import {
  startLive,
  stopLive,
  getLiveStreams,
  getLiveStreamDetails,
  updateLiveStream,
  joinLiveStream,
  leaveLiveStream,
} from '../controllers/liveController';
import { getAgoraToken } from '../controllers/agoraController';
import { optionalAuth } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';

const router = Router();

// Room eligibility and creation
router.get('/check-eligibility', optionalAuth as any, checkRoomEligibility);
router.post('/create', optionalAuth as any, createRoom);

// Admin cleanup (remove duplicates - max 1 room per user)
router.post('/cleanup/duplicate-rooms', cleanupDuplicateRooms);

// Get available countries
router.get('/countries', getAvailableCountries);

// Room routes
router.get('/', getRoomList);
router.post('/', createRoomAdmin);
router.get('/:roomId', getRoomDetails);
router.get('/:roomId/viewers', optionalAuth as any, getRoomViewers);
router.put('/:roomId', updateRoomAdmin);
router.patch('/:roomId', updateRoomAdmin);
router.delete('/:roomId', optionalAuth as any, deleteRoom);
router.get('/:roomId/agora-token', optionalAuth as any, getAgoraToken);
router.post('/:roomId/join', optionalAuth as any, joinRoom);
router.post('/:roomId/leave', optionalAuth as any, leaveRoom);
router.post('/:roomId/seats/toggle', optionalAuth as any, toggleSeat);
router.patch('/:roomId/settings', optionalAuth as any, updateRoomSettings);
router.post('/:roomId/messages', optionalAuth as any, sendRoomMessage);
router.post('/:roomId/gifts', optionalAuth as any, sendRoomGift);
router.post('/:roomId/request-speak', optionalAuth as any, requestToSpeak);

// Mic Request Management (Approval/Rejection for Mic Model)
router.get('/:roomId/mic-requests', optionalAuth as any, getMicRequests);
router.post('/:roomId/mic-requests/approve', optionalAuth as any, approveMicRequest);
router.post('/:roomId/mic-requests/reject', optionalAuth as any, rejectMicRequest);

// Whitelist/Blacklist Management Routes
router.get('/:roomId/whitelist', optionalAuth as any, getWhitelist);
router.post('/:roomId/whitelist/add', optionalAuth as any, addToWhitelist);
router.post('/:roomId/whitelist/remove', optionalAuth as any, removeFromWhitelist);
router.get('/:roomId/blacklist', optionalAuth as any, getBlacklist);
router.get('/:roomId/banned', optionalAuth as any, getBlacklist); // Flutter RoomService alias
router.post('/:roomId/blacklist/add', optionalAuth as any, addToBlacklist);
router.post('/:roomId/blacklist/remove', optionalAuth as any, removeFromBlacklist);

// Background Music Playlist Routes
router.get('/:roomId/music', optionalAuth as any, getRoomMusic);
router.post('/:roomId/music', optionalAuth as any, uploadRoomMusic);
router.delete('/:roomId/music/:musicId', optionalAuth as any, deleteRoomMusic);

// Room Cover Image Upload
router.post('/:roomId/upload-cover-image', optionalAuth as any, uploadImage.single('image'), uploadRoomCoverImage);

// Room Admin & User Control Routes
router.get('/:roomId/admins', optionalAuth as any, getRoomAdmins); // Flutter RoomService alias
router.post('/:roomId/admins/add', optionalAuth as any, addRoomAdmin);
router.post('/:roomId/admins/remove', optionalAuth as any, removeRoomAdmin);
router.post('/:roomId/kick', optionalAuth as any, kickUserFromRoom);
router.post('/:roomId/report', optionalAuth as any, reportUserInRoom);
router.post('/:roomId/clear-chat', optionalAuth as any, clearRoomChat);
router.post('/:roomId/admins', createRoomAdmin);
router.put('/:roomId/admins/:adminId', updateRoomAdmin);

// Lucky Red Packet (Coin Treasure Box) Routes
router.post('/:roomId/red-packet', optionalAuth as any, sendRedPacket);
router.post('/:roomId/red-packet/:packetId/claim', optionalAuth as any, claimRedPacket);

// ============ LIVE STREAMING ROUTES ============

// Get all active live streams
router.get('/live/streams/active', getLiveStreams);

// Start live broadcast
router.post('/live/start', optionalAuth as any, startLive);

// Stop live broadcast
router.post('/live/stop', optionalAuth as any, stopLive);

// Get specific live stream details
router.get('/live/:roomId/details', getLiveStreamDetails);

// Update live stream title/description (supports optional trailing userId from mobile clients)
router.put('/live/:roomId/update/:userId?', optionalAuth as any, updateLiveStream);
router.put('/live/:roomId/update', optionalAuth as any, updateLiveStream);

// Join live stream
router.post('/live/:roomId/join', optionalAuth as any, joinLiveStream);

// Leave live stream
router.post('/live/:roomId/leave', optionalAuth as any, leaveLiveStream);

export default router;
