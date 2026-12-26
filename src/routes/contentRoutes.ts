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
  getMyBadges,
  updateMyEquippedBadges,
  getBadgeById,
  createBadge,
  updateBadge,
  deleteBadge,
  toggleBadgeStatus,
} from '../controllers/contentController';

import { authMiddleware, adminOrEmployeePermission, userOnly } from '../middleware/auth';

const router = Router();

// Banner routes
router.get('/employee/banners', authMiddleware, adminOrEmployeePermission('banner', 'view'), getBanners);
router.get('/banners', getBanners);
router.get('/banners/:id', getBannerById);
router.post('/banners', authMiddleware, adminOrEmployeePermission('banner', 'create'), createBanner);
router.put('/banners/:id', authMiddleware, adminOrEmployeePermission('banner', 'edit'), updateBanner);
router.delete('/banners/:id', authMiddleware, adminOrEmployeePermission('banner', 'delete'), deleteBanner);
router.patch('/banners/:id/status', authMiddleware, adminOrEmployeePermission('banner', 'edit'), toggleBannerStatus);
router.post('/banners/:id/click', trackBannerClick);

// Popup routes
router.get('/popups/home', authMiddleware as any, getHomePopups);
router.get('/popups/destinations', authMiddleware, adminOrEmployeePermission('popups', 'view', 'create', 'edit'), getPopupDestinations);
router.get('/popups', authMiddleware, adminOrEmployeePermission('popups', 'view'), getPopups);
router.get('/popups/:id', authMiddleware, adminOrEmployeePermission('popups', 'view'), getPopupById);
router.post('/popups', authMiddleware, adminOrEmployeePermission('popups', 'create'), createPopup);
router.put('/popups/:id', authMiddleware, adminOrEmployeePermission('popups', 'edit'), updatePopup);
router.delete('/popups/:id', authMiddleware, adminOrEmployeePermission('popups', 'delete'), deletePopup);
router.patch('/popups/:id/status', authMiddleware, adminOrEmployeePermission('popups', 'edit'), togglePopupStatus);
router.post('/popups/:id/click', authMiddleware as any, trackPopupEngagement('clicksCount'));
router.post('/popups/:id/view', authMiddleware as any, trackPopupEngagement('viewsCount'));

// Song routes
router.get('/employee/songs', authMiddleware, adminOrEmployeePermission('song', 'view'), getSongs);
router.get('/songs', getSongs);
router.get('/songs/:id', getSongById);
router.post('/songs', authMiddleware, adminOrEmployeePermission('song', 'create'), createSong);
router.put('/songs/:id', authMiddleware, adminOrEmployeePermission('song', 'edit'), updateSong);
router.delete('/songs/:id', authMiddleware, adminOrEmployeePermission('song', 'delete'), deleteSong);
router.patch('/songs/:id/status', authMiddleware, adminOrEmployeePermission('song', 'edit'), toggleSongStatus);
router.post('/songs/:id/play', trackSongPlay);

// Badge routes
router.get('/employee/badges', authMiddleware, adminOrEmployeePermission('badges', 'view'), getBadges);
router.get('/badges/me', authMiddleware, userOnly, getMyBadges);
router.put('/badges/me/equipped', authMiddleware, userOnly, updateMyEquippedBadges);
router.get('/badges', getBadges);
router.get('/badges/:id', getBadgeById);
router.post('/badges', authMiddleware, adminOrEmployeePermission('badges', 'create'), createBadge);
router.put('/badges/:id', authMiddleware, adminOrEmployeePermission('badges', 'edit'), updateBadge);
router.delete('/badges/:id', authMiddleware, adminOrEmployeePermission('badges', 'delete'), deleteBadge);
router.patch('/badges/:id/status', authMiddleware, adminOrEmployeePermission('badges', 'edit'), toggleBadgeStatus);

export default router;


