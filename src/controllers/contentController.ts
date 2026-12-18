import { Request, Response } from 'express';
import { Banner } from '../models/Banner';
import { Popup } from '../models/Popup';
import { Song } from '../models/Song';
import { Badge } from '../models/Badge';
import { popupDestinations, popupDestinationByValue, popupDestinationValues, popupStoreCategories } from '../constants/popupDestinations';

/* ==========================================================================
   Banner Controllers
   ========================================================================== */

export const getBanners = async (req: Request, res: Response): Promise<void> => {
  try {
    const { targetPage, bannerType, position, status, search } = req.query;
    const query: Record<string, any> = {};

    const pageTarget = (targetPage || bannerType || '').toString().trim();
    if (pageTarget && pageTarget !== 'all') {
      query.$or = [
        { targetPage: pageTarget },
        { targetPage: 'all' },
        { position: pageTarget },
      ];
    }
    if (position && position !== 'all') {
      query.position = position;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      query.title = new RegExp(String(search).trim(), 'i');
    }

    const banners = await Banner.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = banners.map((b) => ({
      ...b.toObject(),
      id: b._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching banners:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getBannerById = async (req: Request, res: Response): Promise<void> => {
  try {
    const banner = await Banner.findById(req.params.id);
    if (!banner) {
      res.status(404).json({ success: false, message: 'Banner not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...banner.toObject(),
        id: banner._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createBanner = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      title,
      image,
      targetPage = 'home_live',
      position = 'hero',
      actionType = 'none',
      actionValue = '',
      status = 'active',
      startDate,
      endDate,
      order,
    } = req.body;

    if (!title || !title.trim()) {
      res.status(400).json({ success: false, message: 'Banner title is required' });
      return;
    }
    if (!image || !image.trim()) {
      res.status(400).json({ success: false, message: 'Banner image is required' });
      return;
    }

    const count = await Banner.countDocuments();
    const banner = new Banner({
      title: title.trim(),
      image: image.trim(),
      targetPage,
      position,
      actionType,
      actionValue: actionValue ? actionValue.trim() : '',
      status,
      startDate: startDate ? new Date(startDate) : undefined,
      endDate: endDate ? new Date(endDate) : undefined,
      order: order !== undefined && order !== null ? Number(order) : count + 1,
    });

    await banner.save();
    req.app.get('socketService')?.emitHomeFeedChanged('banners');
    res.status(201).json({
      success: true,
      data: {
        ...banner.toObject(),
        id: banner._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating banner:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateBanner = async (req: Request, res: Response): Promise<void> => {
  try {
    const updateData: any = { ...req.body };
    if (updateData.title) updateData.title = updateData.title.trim();
    if (updateData.image) updateData.image = updateData.image.trim();
    if (updateData.actionValue !== undefined) updateData.actionValue = updateData.actionValue.trim();

    const banner = await Banner.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!banner) {
      res.status(404).json({ success: false, message: 'Banner not found' });
      return;
    }
    req.app.get('socketService')?.emitHomeFeedChanged('banners');

    res.status(200).json({
      success: true,
      data: {
        ...banner.toObject(),
        id: banner._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating banner:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteBanner = async (req: Request, res: Response): Promise<void> => {
  try {
    const banner = await Banner.findByIdAndDelete(req.params.id);
    if (!banner) {
      res.status(404).json({ success: false, message: 'Banner not found' });
      return;
    }
    req.app.get('socketService')?.emitHomeFeedChanged('banners');
    res.status(200).json({ success: true, message: 'Banner deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting banner:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleBannerStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const banner = await Banner.findById(req.params.id);
    if (!banner) {
      res.status(404).json({ success: false, message: 'Banner not found' });
      return;
    }
    banner.status = banner.status === 'active' ? 'inactive' : 'active';
    await banner.save();
    req.app.get('socketService')?.emitHomeFeedChanged('banners');

    res.status(200).json({
      success: true,
      data: {
        ...banner.toObject(),
        id: banner._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const trackBannerClick = async (req: Request, res: Response): Promise<void> => {
  try {
    const banner = await Banner.findByIdAndUpdate(
      req.params.id,
      { $inc: { clicksCount: 1 } },
      { new: true }
    );
    if (!banner) {
      res.status(404).json({ success: false, message: 'Banner not found' });
      return;
    }
    res.status(200).json({ success: true, data: { clicksCount: banner.clicksCount } });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Popup Controllers
   ========================================================================== */

export const getPopups = async (req: Request, res: Response): Promise<void> => {
  try {
    const { targetType, status, search } = req.query;
    const query: Record<string, any> = {};

    if (targetType && targetType !== 'all') {
      query.targetType = targetType;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim().slice(0, 120).replace(/[.*+?^{}\x24()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [
        { title: searchRegex },
        { buttonText: searchRegex },
        { targetType: searchRegex },
      ];
    }

    const popups = await Popup.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = popups.map((p) => ({
      ...p.toObject(),
      id: p._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching popups:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPopupDestinations = (_req: Request, res: Response): void => {
  res.json({ success: true, data: { destinations: popupDestinations, storeCategories: popupStoreCategories } });
};

export const getPopupById = async (req: Request, res: Response): Promise<void> => {
  try {
    const popup = await Popup.findById(req.params.id);
    if (!popup) {
      res.status(404).json({ success: false, message: 'Popup not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...popup.toObject(),
        id: popup._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

function popupWebUrl(value: string, httpsOnly = false): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:'))
      && !url.username && !url.password;
  } catch {
    return false;
  }
}

function popupImageUrl(value: string): boolean {
  return value.length <= 2048 && (popupWebUrl(value) || /^\/uploads\/[\w./%-]+$/.test(value));
}

function popupWindow(now: Date) {
  return {
    status: 'active',
    $and: [
      { $or: [{ startDate: null }, { startDate: { $lte: now } }] },
      { $or: [{ endDate: null }, { endDate: { $gt: now } }] },
    ],
  };
}



function publishPopups(req: Request) {
  homePopupCache.clear();
  homePopupRequests.clear();
  req.app.get('socketService')?.getIO().emit('home-popups-changed');
}

type PopupCatalogVersion = 'v1' | 'legacy';

function validPopupDestination(type: string, value: string): boolean {
  switch (popupDestinationByValue.get(type)?.kind) {
    case 'id': return /^[a-zA-Z0-9_-]{1,100}$/.test(value);
    case 'url': return popupWebUrl(value, true);
    case 'category': return popupStoreCategories.some((category) => category.value === value);
    default: return popupDestinationByValue.has(type);
  }
}

async function readHomePopups(version: PopupCatalogVersion, limit: number, seenIds: string[]) {
  const now = new Date();
  const image = /^(https?:\/\/|\/uploads\/)/i;
  const targetType = { $in: popupDestinationValues(version) };
  const excludeFilter = seenIds.length > 0 ? { _id: { $nin: seenIds } } : {};
  const [popups, next] = await Promise.all([
    Popup.find({ ...popupWindow(now), image, targetType, ...excludeFilter })
      .sort({ order: 1, createdAt: -1, _id: 1 })
      .limit(limit)
      .select('title image buttonText targetType targetValue triggerEvent endDate').lean(),
    Popup.findOne({ status: 'active', startDate: { $gt: now }, image, targetType })
      .sort({ startDate: 1 }).select('startDate').lean(),
  ]);
  const data = popups
    .filter((p) => popupImageUrl(p.image) && validPopupDestination(p.targetType, p.targetValue ?? ''))
    .map(({ _id, ...p }) => ({ id: String(_id), ...p }));
  const nextStart = next?.startDate?.getTime();
  const validUntil = Math.min(Date.now() + 10000, nextStart ?? Infinity,
    ...data.map((p) => p.endDate?.getTime() ?? Infinity));
  return { data, nextStart, validUntil };
}

const homePopupRequests = new Map<string, ReturnType<typeof readHomePopups>>();
const homePopupCache = new Map<string, Awaited<ReturnType<typeof readHomePopups>>>();

async function getHomePopupSnapshot(version: PopupCatalogVersion, limit = 20, seenIds: string[] = []) {
  // cache key includes seen IDs so each user gets fresh result
  const key = `${version}:${limit}:${seenIds.join(',')}`;
  for (;;) {
    const cached = homePopupCache.get(key);
    if (cached && Date.now() < cached.validUntil) return cached;
    const request = homePopupRequests.get(key) ?? readHomePopups(version, limit, seenIds);
    homePopupRequests.set(key, request);
    try {
      const snapshot = await request;
      if (homePopupRequests.get(key) === request) homePopupCache.set(key, snapshot);
    } finally {
      if (homePopupRequests.get(key) === request) homePopupRequests.delete(key);
    }
  }
}

export const getHomePopups = async (req: Request, res: Response): Promise<void> => {
  try {
    const version = req.query.screenTargets === 'v1' ? 'v1' : 'legacy';
    const limit = Math.min(parseInt(String(req.query.limit ?? '20'), 10) || 20, 20);
    const seenRaw = String(req.query.seen ?? '').trim();
    const seenIds = seenRaw
      ? seenRaw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50)
      : [];
    const { data, nextStart } = await getHomePopupSnapshot(version, limit, seenIds);
    res.set('Cache-Control', 'private, no-store');
    res.json({ success: true, data, nextRefreshMs: nextStart ? Math.max(0, nextStart - Date.now()) : null });
  } catch (error) {
    console.error('Error fetching Home popups:', error);
    res.status(500).json({ success: false, message: 'Could not load Home popups' });
  }
};

function applyPopupFields(popup: InstanceType<typeof Popup>, body: Record<string, unknown>) {
  const textLimits = { title: 120, image: 2048, buttonText: 48, targetType: 24, targetValue: 2048, triggerEvent: 24, status: 16 };
  for (const field of Object.keys(textLimits) as Array<keyof typeof textLimits>) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.trim().length > textLimits[field]) {
      throw new Error('Invalid ' + field);
    }
    popup.set(field, value.trim());
  }
  for (const field of ['startDate', 'endDate'] as const) {
    const value = body[field];
    if (value === undefined) continue;
    if (value === null || value === '') {
      popup[field] = undefined;
    } else {
      if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
        throw new Error('Set a valid date and time for ' + field);
      }
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw new Error('Invalid ' + field);
      popup[field] = date;
    }
  }
  if (body.order !== undefined) {
    if (typeof body.order !== 'number' || !Number.isSafeInteger(body.order) || body.order < 0 || body.order > 999999) {
      throw new Error('Priority must be a whole number between 0 and 999999');
    }
    popup.order = body.order;
  }
  if (!popupImageUrl(popup.image ?? '')) throw new Error('Upload an image or enter a valid image URL');
  if (popup.startDate && popup.endDate && popup.startDate >= popup.endDate) {
    throw new Error('End time must be later than start time');
  }
  const destination = popupDestinationByValue.get(popup.targetType);
  if (!destination) throw new Error('Select an available app destination');
  if (!validPopupDestination(popup.targetType, popup.targetValue ?? '')) {
    throw new Error(`Enter a valid ${destination.field ?? 'destination'}`);
  }
  if (!destination.field) popup.targetValue = '';
}

export const createPopup = async (req: Request, res: Response): Promise<void> => {
  try {
    const popup = new Popup({ targetType: 'none' });
    applyPopupFields(popup, req.body ?? {});
    await popup.save();
    publishPopups(req);
    res.status(201).json({ success: true, data: { ...popup.toObject(), id: String(popup._id) } });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updatePopup = async (req: Request, res: Response): Promise<void> => {
  try {
    const popup = await Popup.findById(req.params.id);
    if (!popup) {
      res.status(404).json({ success: false, message: 'Popup not found' });
      return;
    }
    applyPopupFields(popup, req.body ?? {});
    await popup.save();
    publishPopups(req);
    res.json({ success: true, data: { ...popup.toObject(), id: String(popup._id) } });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deletePopup = async (req: Request, res: Response): Promise<void> => {
  try {
    const popup = await Popup.findByIdAndDelete(req.params.id);
    if (!popup) {
      res.status(404).json({ success: false, message: 'Popup not found' });
      return;
    }
    publishPopups(req);
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const togglePopupStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const popup = await Popup.findById(req.params.id);
    if (!popup) {
      res.status(404).json({ success: false, message: 'Popup not found' });
      return;
    }
    if (popup.status === 'inactive') applyPopupFields(popup, {});
    popup.status = popup.status === 'active' ? 'inactive' : 'active';
    await popup.save();
    publishPopups(req);
    res.json({ success: true, data: { ...popup.toObject(), id: String(popup._id) } });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const trackPopupEngagement = (field: 'viewsCount' | 'clicksCount') =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      const popup = await Popup.findOneAndUpdate(
        { _id: req.params.id, ...popupWindow(new Date()) },
        { $inc: { [field]: 1 } },
        { new: true, timestamps: false, projection: { [field]: 1 } },
      );
      if (!popup) {
        res.status(404).json({ success: false, message: 'Popup not available' });
        return;
      }
      res.json({ success: true, data: { [field]: popup[field] } });
    } catch {
      res.status(400).json({ success: false, message: 'Invalid popup' });
    }
  };

/* ==========================================================================
   Song Controllers
   ========================================================================== */

export const getSongs = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, status, search, isTrending } = req.query;
    const query: Record<string, any> = {};

    if (category && category !== 'all') {
      query.category = category;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (isTrending !== undefined && isTrending !== 'all') {
      query.isTrending = isTrending === 'true';
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [
        { title: searchRegex },
        { singer: searchRegex },
        { category: searchRegex },
      ];
    }

    const songs = await Song.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = songs.map((s) => ({
      ...s.toObject(),
      id: s._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching songs:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getSongById = async (req: Request, res: Response): Promise<void> => {
  try {
    const song = await Song.findById(req.params.id);
    if (!song) {
      res.status(404).json({ success: false, message: 'Song not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...song.toObject(),
        id: song._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const validSongUrl = (value: unknown): boolean => {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
};

export const createSong = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      title,
      singer,
      audioUrl,
      coverImage,
      duration,
      durationFormatted,
      category = 'General',
      status = 'active',
      isTrending = false,
      order,
    } = req.body;

    if (typeof title !== 'string' || !title.trim()) {
      res.status(400).json({ success: false, message: 'Song title is required' });
      return;
    }
    if (typeof singer !== 'string' || !singer.trim()) {
      res.status(400).json({ success: false, message: 'Singer name is required' });
      return;
    }
    if (!validSongUrl(audioUrl)) {
      res.status(400).json({ success: false, message: 'Enter a valid HTTP or HTTPS audio URL.' });
      return;
    }
    if (coverImage && !validSongUrl(coverImage)) {
      res.status(400).json({ success: false, message: 'Enter a valid HTTP or HTTPS cover image URL.' });
      return;
    }

    const count = await Song.countDocuments();

    const song = new Song({
      title: title.trim(),
      singer: singer.trim(),
      audioUrl: audioUrl.trim(),
      coverImage: coverImage ? coverImage.trim() : '',
      duration: duration !== undefined ? Number(duration) : 0,
      durationFormatted: durationFormatted ? durationFormatted.trim() : '',
      category: category ? category.trim() : 'General',
      status,
      isTrending: !!isTrending,
      order: order !== undefined && order !== null ? Number(order) : count + 1,
    });

    await song.save();
    res.status(201).json({
      success: true,
      data: {
        ...song.toObject(),
        id: song._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating song:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateSong = async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body ?? {};
    const updateData: Record<string, unknown> = {};
    for (const field of ['title', 'singer', 'audioUrl', 'coverImage', 'category', 'durationFormatted']) {
      if (body[field] === undefined) continue;
      if (typeof body[field] !== 'string') throw new Error(`Invalid ${field}`);
      updateData[field] = body[field].trim();
    }
    for (const field of ['title', 'singer']) {
      if (field in updateData && !updateData[field]) throw new Error(`${field} is required`);
    }
    if ('audioUrl' in updateData && !validSongUrl(updateData.audioUrl)) throw new Error('Enter a valid HTTP or HTTPS audio URL.');
    if (updateData.coverImage && !validSongUrl(updateData.coverImage)) throw new Error('Enter a valid HTTP or HTTPS cover image URL.');
    for (const field of ['duration', 'order']) {
      if (body[field] === undefined) continue;
      const value = Number(body[field]);
      if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid ${field}`);
      updateData[field] = value;
    }
    if (body.status !== undefined) {
      if (!['active', 'inactive'].includes(body.status)) throw new Error('Invalid status');
      updateData.status = body.status;
    }
    if (body.isTrending !== undefined) {
      if (typeof body.isTrending !== 'boolean') throw new Error('Invalid trending setting');
      updateData.isTrending = body.isTrending;
    }

    const song = await Song.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true });
    if (!song) {
      res.status(404).json({ success: false, message: 'Song not found' });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        ...song.toObject(),
        id: song._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating song:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteSong = async (req: Request, res: Response): Promise<void> => {
  try {
    const song = await Song.findByIdAndDelete(req.params.id);
    if (!song) {
      res.status(404).json({ success: false, message: 'Song not found' });
      return;
    }
    res.status(200).json({ success: true, message: 'Song deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting song:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleSongStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const song = await Song.findById(req.params.id);
    if (!song) {
      res.status(404).json({ success: false, message: 'Song not found' });
      return;
    }
    song.status = song.status === 'active' ? 'inactive' : 'active';
    await song.save();

    res.status(200).json({
      success: true,
      data: {
        ...song.toObject(),
        id: song._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const trackSongPlay = async (req: Request, res: Response): Promise<void> => {
  try {
    const song = await Song.findByIdAndUpdate(
      req.params.id,
      { $inc: { playCount: 1 } },
      { new: true }
    );
    if (!song) {
      res.status(404).json({ success: false, message: 'Song not found' });
      return;
    }
    res.status(200).json({ success: true, data: { playCount: song.playCount } });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Badge Controllers
   ========================================================================== */

export const getBadges = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, status, search } = req.query;

    const query: Record<string, any> = {};

    if (category && category !== 'all') {
      query.category = category;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      query.$or = [
        { name: new RegExp(String(search).trim(), 'i') },
        { description: new RegExp(String(search).trim(), 'i') },
        { level: new RegExp(String(search).trim(), 'i') },
      ];
    }

    const badges = await Badge.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = badges.map((b) => ({
      ...b.toObject(),
      id: b._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching badges:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getBadgeById = async (req: Request, res: Response): Promise<void> => {
  try {
    const badge = await Badge.findById(req.params.id);
    if (!badge) {
      res.status(404).json({ success: false, message: 'Badge not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...badge.toObject(),
        id: badge._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createBadge = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, icon, description, category, level, order, status, targetCount } = req.body;

    if (!name || !icon) {
      res.status(400).json({ success: false, message: 'Name and icon are required' });
      return;
    }

    const badge = new Badge({
      name,
      icon,
      description: description || '',
      category: category || 'achievement',
      level: level || 'Lv.1',
      order: order !== undefined ? Number(order) : 0,
      status: status || 'active',
      targetCount: targetCount ? Number(targetCount) : 1,
    });

    await badge.save();

    res.status(201).json({
      success: true,
      data: {
        ...badge.toObject(),
        id: badge._id.toString(),
      },
      message: 'Badge created successfully',
    });
  } catch (error: any) {
    console.error('Error creating badge:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateBadge = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, icon, description, category, level, order, status, targetCount } = req.body;

    const badge = await Badge.findById(req.params.id);
    if (!badge) {
      res.status(404).json({ success: false, message: 'Badge not found' });
      return;
    }

    if (name !== undefined) badge.name = name;
    if (icon !== undefined) badge.icon = icon;
    if (description !== undefined) badge.description = description;
    if (category !== undefined) badge.category = category;
    if (level !== undefined) badge.level = level;
    if (order !== undefined) badge.order = Number(order);
    if (status !== undefined) badge.status = status;
    if (targetCount !== undefined) badge.targetCount = Number(targetCount);

    await badge.save();

    res.status(200).json({
      success: true,
      data: {
        ...badge.toObject(),
        id: badge._id.toString(),
      },
      message: 'Badge updated successfully',
    });
  } catch (error: any) {
    console.error('Error updating badge:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteBadge = async (req: Request, res: Response): Promise<void> => {
  try {
    const badge = await Badge.findByIdAndDelete(req.params.id);
    if (!badge) {
      res.status(404).json({ success: false, message: 'Badge not found' });
      return;
    }
    res.status(200).json({ success: true, message: 'Badge deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting badge:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleBadgeStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const badge = await Badge.findById(req.params.id);
    if (!badge) {
      res.status(404).json({ success: false, message: 'Badge not found' });
      return;
    }
    badge.status = badge.status === 'active' ? 'inactive' : 'active';
    await badge.save();

    res.status(200).json({
      success: true,
      data: {
        ...badge.toObject(),
        id: badge._id.toString(),
      },
      message: `Badge status changed to ${badge.status}`,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};



