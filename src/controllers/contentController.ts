import { Request, Response } from 'express';
import { Banner } from '../models/Banner';
import { Popup } from '../models/Popup';
import { Song } from '../models/Song';
import { Badge } from '../models/Badge';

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
      const searchRegex = new RegExp(String(search).trim(), 'i');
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

export const createPopup = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      title,
      image,
      buttonText = 'Join Now',
      targetType = 'live_room',
      targetValue = '',
      triggerEvent = 'app_launch',
      status = 'active',
      startDate,
      endDate,
      order,
    } = req.body;

    if (!image || !image.trim()) {
      res.status(400).json({ success: false, message: 'Popup image is required' });
      return;
    }

    const count = await Popup.countDocuments();
    const finalTitle = (title && title.trim()) || `Popup Notification ${count + 1}`;

    const popup = new Popup({
      title: finalTitle,
      image: image.trim(),
      buttonText: (buttonText && buttonText.trim()) || 'Join Now',
      targetType,
      targetValue: targetValue ? targetValue.trim() : '',
      triggerEvent,
      status,
      startDate: startDate ? new Date(startDate) : undefined,
      endDate: endDate ? new Date(endDate) : undefined,
      order: order !== undefined && order !== null ? Number(order) : count + 1,
    });

    await popup.save();
    res.status(201).json({
      success: true,
      data: {
        ...popup.toObject(),
        id: popup._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating popup:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updatePopup = async (req: Request, res: Response): Promise<void> => {
  try {
    const updateData: any = { ...req.body };
    if (updateData.title) updateData.title = updateData.title.trim();
    if (updateData.image) updateData.image = updateData.image.trim();
    if (updateData.buttonText) updateData.buttonText = updateData.buttonText.trim();
    if (updateData.targetValue !== undefined) updateData.targetValue = updateData.targetValue.trim();

    const popup = await Popup.findByIdAndUpdate(req.params.id, updateData, { new: true });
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
    console.error('Error updating popup:', error);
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
    res.status(200).json({ success: true, message: 'Popup deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting popup:', error);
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
    popup.status = popup.status === 'active' ? 'inactive' : 'active';
    await popup.save();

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

export const trackPopupClick = async (req: Request, res: Response): Promise<void> => {
  try {
    const popup = await Popup.findByIdAndUpdate(
      req.params.id,
      { $inc: { clicksCount: 1 } },
      { new: true }
    );
    if (!popup) {
      res.status(404).json({ success: false, message: 'Popup not found' });
      return;
    }
    res.status(200).json({ success: true, data: { clicksCount: popup.clicksCount } });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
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
      const searchRegex = new RegExp(String(search).trim(), 'i');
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

    if (!title || !title.trim()) {
      res.status(400).json({ success: false, message: 'Song title is required' });
      return;
    }
    if (!singer || !singer.trim()) {
      res.status(400).json({ success: false, message: 'Singer name is required' });
      return;
    }
    if (!audioUrl || !audioUrl.trim()) {
      res.status(400).json({ success: false, message: 'Audio file / song URL is required' });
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
    const updateData: any = { ...req.body };
    if (updateData.title) updateData.title = updateData.title.trim();
    if (updateData.singer) updateData.singer = updateData.singer.trim();
    if (updateData.audioUrl) updateData.audioUrl = updateData.audioUrl.trim();
    if (updateData.coverImage !== undefined) updateData.coverImage = updateData.coverImage.trim();
    if (updateData.category) updateData.category = updateData.category.trim();

    const song = await Song.findByIdAndUpdate(req.params.id, updateData, { new: true });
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



