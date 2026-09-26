import { Request, Response } from 'express';
import { StoreItem, StoreCategory } from '../models/StoreItem';
import { User } from '../models/User';

/* ==========================================================================
   Store Controllers (Theme, Avatar Frame, Entry Effect, Special Badge, Chat Bubble)
   ========================================================================== */

/**
 * Get all store items (with category, status, search filtering)
 * GET /api/store/items
 */
export const getStoreItems = async (req: Request, res: Response): Promise<void> => {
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
      query.name = new RegExp(String(search).trim(), 'i');
    }

    const items = await StoreItem.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = items.map((item) => ({
      ...item.toObject(),
      id: item._id.toString(),
      _id: item._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching store items:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch store items' });
  }
};

/**
 * Get single store item by ID
 * GET /api/store/items/:id
 */
export const getStoreItemById = async (req: Request, res: Response): Promise<void> => {
  try {
    const item = await StoreItem.findById(req.params.id);
    if (!item) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...item.toObject(),
        id: item._id.toString(),
        _id: item._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch store item' });
  }
};

/**
 * Create new store item
 * POST /api/store/items
 */
export const createStoreItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      category,
      image,
      previewUrl = '',
      price = 0,
      validityDays = 30,
      badge = '',
      status = 'active',
      order,
      description = '',
    } = req.body;

    if (!name || !name.trim()) {
      res.status(400).json({ success: false, message: 'Item name is required' });
      return;
    }
    if (!category || !['theme', 'avatar_frame', 'entry_effect', 'special_badge', 'chat_bubble'].includes(category)) {
      res.status(400).json({ success: false, message: 'Valid category is required' });
      return;
    }
    if (!image || !image.trim()) {
      res.status(400).json({ success: false, message: 'Item image is required' });
      return;
    }

    const count = await StoreItem.countDocuments({ category });
    const newItem = new StoreItem({
      name: name.trim(),
      category: category as StoreCategory,
      image: image.trim(),
      previewUrl: previewUrl ? previewUrl.trim() : '',
      price: Math.max(0, Number(price) || 0),
      validityDays: Number(validityDays) || 30,
      badge: badge ? badge.trim() : '',
      status,
      order: order !== undefined && order !== null ? Number(order) : count + 1,
      description: description ? description.trim() : '',
    });

    await newItem.save();

    res.status(201).json({
      success: true,
      message: 'Store item created successfully',
      data: {
        ...newItem.toObject(),
        id: newItem._id.toString(),
        _id: newItem._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating store item:', error);
    res.status(400).json({ success: false, message: error.message || 'Failed to create store item' });
  }
};

/**
 * Update store item
 * PUT /api/store/items/:id
 */
export const updateStoreItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const updateData: any = { ...req.body };
    if (updateData.name) updateData.name = updateData.name.trim();
    if (updateData.image) updateData.image = updateData.image.trim();
    if (updateData.previewUrl !== undefined) updateData.previewUrl = updateData.previewUrl.trim();
    if (updateData.badge !== undefined) updateData.badge = updateData.badge.trim();
    if (updateData.description !== undefined) updateData.description = updateData.description.trim();
    if (updateData.price !== undefined) updateData.price = Math.max(0, Number(updateData.price) || 0);
    if (updateData.validityDays !== undefined) updateData.validityDays = Number(updateData.validityDays) || 30;

    const item = await StoreItem.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!item) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Store item updated successfully',
      data: {
        ...item.toObject(),
        id: item._id.toString(),
        _id: item._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating store item:', error);
    res.status(400).json({ success: false, message: error.message || 'Failed to update store item' });
  }
};

/**
 * Delete store item
 * DELETE /api/store/items/:id
 */
export const deleteStoreItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const item = await StoreItem.findByIdAndDelete(req.params.id);
    if (!item) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }
    res.status(200).json({ success: true, message: 'Store item deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting store item:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to delete store item' });
  }
};

/**
 * Toggle store item active status
 * PATCH /api/store/items/:id/status
 */
export const toggleStoreItemStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const item = await StoreItem.findById(req.params.id);
    if (!item) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }

    item.status = item.status === 'active' ? 'inactive' : 'active';
    await item.save();

    res.status(200).json({
      success: true,
      message: `Store item status changed to ${item.status}`,
      data: {
        ...item.toObject(),
        id: item._id.toString(),
        _id: item._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error toggling store item status:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to toggle status' });
  }
};

/**
 * Purchase a store item using user coins
 * POST /api/store/purchase
 */
export const purchaseStoreItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId, userId } = req.body;
    const effectiveUserId = userId || (req as any).user?.id || (req as any).user?._id;

    if (!itemId) {
      res.status(400).json({ success: false, message: 'itemId is required' });
      return;
    }
    if (!effectiveUserId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const item = await StoreItem.findById(itemId);
    if (!item || item.status !== 'active') {
      res.status(404).json({ success: false, message: 'Item not found or inactive' });
      return;
    }

    const user = await User.findById(effectiveUserId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    if ((user.coins || 0) < item.price) {
      res.status(400).json({
        success: false,
        message: `Insufficient coins. You have ${user.coins || 0} coins, but this item costs ${item.price} coins.`,
      });
      return;
    }

    // Deduct coins and increment item sales count
    user.coins = (user.coins || 0) - item.price;
    await user.save();

    item.salesCount = (item.salesCount || 0) + 1;
    await item.save();

    res.status(200).json({
      success: true,
      message: `Successfully purchased ${item.name}!`,
      data: {
        item: {
          id: item._id.toString(),
          name: item.name,
          category: item.category,
          validityDays: item.validityDays,
        },
        remainingCoins: user.coins,
      },
    });
  } catch (error: any) {
    console.error('Error purchasing store item:', error);
    res.status(500).json({ success: false, message: error.message || 'Purchase failed' });
  }
};

