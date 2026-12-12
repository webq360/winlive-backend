import { Router } from 'express';
import {
  getBanners,
  getBannerById,
  createBanner,
  updateBanner,
  deleteBanner,
  toggleBannerStatus,
  trackBannerClick,
  getPopups,
  getHomePopups,
  getPopupDestinations,
  getPopupById,
  createPopup,
  updatePopup,
  deletePopup,
  togglePopupStatus,
  trackPopupEngagement,
  getSongs,
  getSongById,
  createSong,
  updateSong,
  deleteSong,
  toggleSongStatus,
  trackSongPlay,
  getBadges,
  getBadgeById,
  createBadge,
  updateBadge,
  deleteBadge,
  toggleBadgeStatus,
} from '../controllers/contentController';

import { authMiddleware, adminOnly } from '../middleware/auth';

const router = Router();

// Banner routes
router.get('/banners', getBanners);
router.get('/banners/:id', getBannerById);
router.post('/banners', authMiddleware as any, adminOnly as any, createBanner);
router.put('/banners/:id', authMiddleware as any, adminOnly as any, updateBanner);
router.delete('/banners/:id', authMiddleware as any, adminOnly as any, deleteBanner);
router.patch('/banners/:id/status', authMiddleware as any, adminOnly as any, toggleBannerStatus);
router.post('/banners/:id/click', trackBannerClick);

// Popup routes
router.get('/popups/home', authMiddleware as any, getHomePopups);
router.get('/popups/destinations', authMiddleware as any, adminOnly as any, getPopupDestinations);
router.get('/popups', authMiddleware as any, adminOnly as any, getPopups);
router.get('/popups/:id', authMiddleware as any, adminOnly as any, getPopupById);
router.post('/popups', authMiddleware as any, adminOnly as any, createPopup);
router.put('/popups/:id', authMiddleware as any, adminOnly as any, updatePopup);
router.delete('/popups/:id', authMiddleware as any, adminOnly as any, deletePopup);
router.patch('/popups/:id/status', authMiddleware as any, adminOnly as any, togglePopupStatus);
router.post('/popups/:id/click', authMiddleware as any, trackPopupEngagement('clicksCount'));
router.post('/popups/:id/view', authMiddleware as any, trackPopupEngagement('viewsCount'));

// Song routes
router.get('/songs', getSongs);
router.get('/songs/:id', getSongById);
router.post('/songs', authMiddleware as any, adminOnly as any, createSong);
router.put('/songs/:id', authMiddleware as any, adminOnly as any, updateSong);
router.delete('/songs/:id', authMiddleware as any, adminOnly as any, deleteSong);
router.patch('/songs/:id/status', authMiddleware as any, adminOnly as any, toggleSongStatus);
router.post('/songs/:id/play', trackSongPlay);

// Badge routes
router.get('/badges', getBadges);
router.get('/badges/:id', getBadgeById);
router.post('/badges', authMiddleware as any, adminOnly as any, createBadge);
router.put('/badges/:id', authMiddleware as any, adminOnly as any, updateBadge);
router.delete('/badges/:id', authMiddleware as any, adminOnly as any, deleteBadge);
router.patch('/badges/:id/status', authMiddleware as any, adminOnly as any, toggleBadgeStatus);

export default router;


