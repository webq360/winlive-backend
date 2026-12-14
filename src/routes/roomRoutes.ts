import { requireRoomAccess } from '../utils/roomAccess';
import { Router } from 'express';
import {
  getRoomDetails,
  getRoomHostGifterRanking,
  joinRoom,
  leaveRoom,
  getHostExitAdmins,
  exitAsHost,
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
  checkRoomEligibility,
  createRoom,
  deleteRoom,
  joinRoomByCode,
  getAvailableCountries,
  cleanupDuplicateRooms,
  uploadRoomCoverImage,
  approveMicRequest,
  rejectMicRequest,
  cancelMicRequest,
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
  getActiveGlobalRedPackets,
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
import { authMiddleware, adminOnly, adminOrEmployeePermission, optionalAuth } from '../middleware/auth';
import { uploadImage } from '../middleware/uploadMiddleware';

const router = Router();

// Room eligibility and creation
router.get('/check-eligibility', authMiddleware as any, checkRoomEligibility);
router.post('/create', authMiddleware as any, createRoom);
router.post('/join-by-code', authMiddleware as any, joinRoomByCode);

// Admin cleanup (remove duplicates - max 1 room per user)
router.post('/cleanup/duplicate-rooms', authMiddleware as any, adminOnly as any, cleanupDuplicateRooms);

// Get available countries
router.get('/countries', getAvailableCountries);

// Room routes
router.get('/', optionalAuth as any, getRoomList);
router.get('/employee/list', authMiddleware, adminOrEmployeePermission('liveRooms', 'view'), getRoomList);
router.put('/employee/:roomId', authMiddleware, adminOrEmployeePermission('liveRooms', 'moderate'), updateRoomAdmin);
router.delete('/employee/:roomId', authMiddleware, adminOrEmployeePermission('liveRooms', 'delete'), deleteRoomAdmin);
router.get('/red-packets/active', optionalAuth as any, getActiveGlobalRedPackets);
router.get('/:roomId/gifter-ranking', optionalAuth as any, requireRoomAccess, getRoomHostGifterRanking);
router.post('/', authMiddleware as any, adminOnly as any, createRoomAdmin);
router.get('/:roomId', optionalAuth as any, requireRoomAccess, getRoomDetails);
router.get('/:roomId/viewers', authMiddleware as any, requireRoomAccess, getRoomViewers);
router.put('/:roomId', authMiddleware as any, adminOnly as any, updateRoomAdmin);
router.patch('/:roomId', authMiddleware as any, adminOnly as any, updateRoomAdmin);
router.delete('/:roomId', authMiddleware as any, deleteRoom);
router.get('/:roomId/agora-token', authMiddleware as any, getAgoraToken);
router.post('/:roomId/join', authMiddleware as any, joinRoom);
router.post('/:roomId/leave', authMiddleware as any, leaveRoom);
router.get('/:roomId/host-exit/admins', authMiddleware as any, getHostExitAdmins);
router.post('/:roomId/host-exit', authMiddleware as any, exitAsHost);
router.post('/:roomId/seats/toggle', authMiddleware as any, requireRoomAccess, toggleSeat);
router.patch('/:roomId/settings', authMiddleware as any, updateRoomSettings);
router.post('/:roomId/messages', authMiddleware as any, requireRoomAccess, sendRoomMessage);
router.post('/:roomId/gifts', authMiddleware as any, requireRoomAccess, sendRoomGift);
router.post('/:roomId/request-speak', authMiddleware as any, requireRoomAccess, requestToSpeak);

// Mic Request Management (Approval/Rejection for Mic Model)
router.get('/:roomId/mic-requests', authMiddleware as any, requireRoomAccess, getMicRequests);
router.post('/:roomId/mic-requests/approve', authMiddleware as any, approveMicRequest);
router.post('/:roomId/mic-requests/reject', authMiddleware as any, rejectMicRequest);
router.delete('/:roomId/mic-requests/me', authMiddleware as any, requireRoomAccess, cancelMicRequest);

// Whitelist/Blacklist Management Routes
router.get('/:roomId/whitelist', authMiddleware as any, getWhitelist);
router.post('/:roomId/whitelist/add', authMiddleware as any, addToWhitelist);
router.post('/:roomId/whitelist/remove', authMiddleware as any, removeFromWhitelist);
router.get('/:roomId/blacklist', authMiddleware as any, getBlacklist);
router.get('/:roomId/banned', authMiddleware as any, getBlacklist); // Flutter RoomService alias
router.post('/:roomId/blacklist/add', authMiddleware as any, addToBlacklist);
router.post('/:roomId/blacklist/remove', authMiddleware as any, removeFromBlacklist);

// Background Music Playlist Routes
router.get('/:roomId/music', authMiddleware as any, requireRoomAccess, getRoomMusic);
router.post('/:roomId/music', authMiddleware as any, requireRoomAccess, uploadRoomMusic);
router.delete('/:roomId/music/:musicId', authMiddleware as any, requireRoomAccess, deleteRoomMusic);

// Room Cover Image Upload
router.post('/:roomId/upload-cover-image', authMiddleware as any, uploadImage.single('image'), uploadRoomCoverImage);

// Room Admin & User Control Routes
router.get('/:roomId/admins', authMiddleware as any, getRoomAdmins); // Flutter RoomService alias
router.post('/:roomId/admins/add', authMiddleware as any, addRoomAdmin);
router.post('/:roomId/admins/remove', authMiddleware as any, removeRoomAdmin);
router.post('/:roomId/kick', authMiddleware as any, kickUserFromRoom);
router.post('/:roomId/report', authMiddleware as any, reportUserInRoom);
router.post('/:roomId/clear-chat', authMiddleware as any, clearRoomChat);
router.post('/:roomId/admins', authMiddleware as any, adminOnly as any, createRoomAdmin);
router.put('/:roomId/admins/:adminId', authMiddleware as any, adminOnly as any, updateRoomAdmin);

// Lucky Red Packet (Coin Treasure Box) Routes
router.post('/:roomId/red-packet', authMiddleware as any, requireRoomAccess, sendRedPacket);
router.post('/:roomId/red-packet/:packetId/claim', authMiddleware as any, requireRoomAccess, claimRedPacket);

// ============ LIVE STREAMING ROUTES ============

// Get all active live streams
router.get('/live/streams/active', optionalAuth as any, getLiveStreams);

// Start live broadcast
router.post('/live/start', authMiddleware as any, startLive);
router.post('/live/start/configured', authMiddleware as any, startLive);

// Stop live broadcast
router.post('/live/stop', authMiddleware as any, stopLive);

// Get specific live stream details
router.get('/live/:roomId/details', optionalAuth as any, getLiveStreamDetails);

// Update live stream title/description (supports optional trailing userId from mobile clients)
router.put('/live/:roomId/update/:userId?', authMiddleware as any, updateLiveStream);
router.put('/live/:roomId/update', authMiddleware as any, updateLiveStream);

// Join live stream
router.post('/live/:roomId/join', authMiddleware as any, joinLiveStream);

// Leave live stream
router.post('/live/:roomId/leave', authMiddleware as any, leaveLiveStream);

export default router;
