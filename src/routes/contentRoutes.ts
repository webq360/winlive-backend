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
  getPopupById,
  createPopup,
  updatePopup,
  deletePopup,
  togglePopupStatus,
  trackPopupClick,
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

const router = Router();

// Banner routes
router.get('/banners', getBanners);
router.get('/banners/:id', getBannerById);
router.post('/banners', createBanner);
router.put('/banners/:id', updateBanner);
router.delete('/banners/:id', deleteBanner);
router.patch('/banners/:id/status', toggleBannerStatus);
router.post('/banners/:id/click', trackBannerClick);

// Popup routes
router.get('/popups', getPopups);
router.get('/popups/:id', getPopupById);
router.post('/popups', createPopup);
router.put('/popups/:id', updatePopup);
router.delete('/popups/:id', deletePopup);
router.patch('/popups/:id/status', togglePopupStatus);
router.post('/popups/:id/click', trackPopupClick);

// Song routes
router.get('/songs', getSongs);
router.get('/songs/:id', getSongById);
router.post('/songs', createSong);
router.put('/songs/:id', updateSong);
router.delete('/songs/:id', deleteSong);
router.patch('/songs/:id/status', toggleSongStatus);
router.post('/songs/:id/play', trackSongPlay);

// Badge routes
router.get('/badges', getBadges);
router.get('/badges/:id', getBadgeById);
router.post('/badges', createBadge);
router.put('/badges/:id', updateBadge);
router.delete('/badges/:id', deleteBadge);
router.patch('/badges/:id/status', toggleBadgeStatus);

export default router;


