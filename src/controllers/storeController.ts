import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { StoreItem, StoreCategory } from '../models/StoreItem';
import { User } from '../models/User';
import { isCloudinaryConfigured, uploadBase64ToCloudinary } from '../config/cloudinary';

/* ==========================================================================
   Store Controllers (Theme, Avatar Frame, Entry Effect, Special Badge, Chat Bubble)
   ========================================================================== */

/**
 * Helper to resolve user by ObjectId string, numeric userId, or username
 */
const findUserByAnyId = async (idOrVal: any) => {
  if (!idOrVal) return null;
  if (idOrVal instanceof mongoose.Types.ObjectId) {
    return await User.findById(idOrVal);
  }
  if (typeof idOrVal === 'object' && idOrVal !== null) {
    idOrVal = idOrVal._id || idOrVal.id || idOrVal.userId;
  }
  const str = String(idOrVal).trim();
  if (!str) return null;
  if (mongoose.Types.ObjectId.isValid(str) && str.length === 24) {
    const user = await User.findById(str);
    if (user) return user;
  }
  const num = Number(str);
  if (!isNaN(num)) {
    const user = await User.findOne({ userId: num });
    if (user) return user;
  }
  return await User.findOne({ username: str });
};

/**
 * Helper to resolve an allowedUser reference into a valid mongoose.Types.ObjectId
 */
const resolveToObjectId = async (val: any): Promise<mongoose.Types.ObjectId | null> => {
  if (!val) return null;
  if (val instanceof mongoose.Types.ObjectId) return val;
  if (typeof val === 'object' && val !== null) {
    val = val._id || val.id || val.userId;
  }
  const str = String(val).trim();
  if (!str) return null;
  if (mongoose.Types.ObjectId.isValid(str) && str.length === 24) {
    return new mongoose.Types.ObjectId(str);
  }
  const num = Number(str);
  if (!isNaN(num)) {
    const user = await User.findOne({ userId: num }).select('_id');
    if (user && user._id) {
      return user._id as mongoose.Types.ObjectId;
    }
  }
  const userByUsername = await User.findOne({ username: str }).select('_id');
  if (userByUsername && userByUsername._id) {
    return userByUsername._id as mongoose.Types.ObjectId;
  }
  return null;
};

/**
 * Get all store items (with category, status, search filtering)
 * GET /api/store/items
 */
export const getStoreItems = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, status, search, scope, userId, displayUserId } = req.query;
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

    const isAdmin =
      scope === 'admin' ||
      (req as any).user?.role === 'admin' ||
      (req as any).user?.role === 'superadmin';

    if (!isAdmin) {
      // Normal/app user store query:
      // Resolve user identity from decoded JWT, HTTP headers, or query parameters
      const rawUserId =
        (req as any).user?.id ||
        (req as any).user?._id ||
        req.headers['x-user-id'] ||
        userId ||
        displayUserId ||
        req.headers['x-display-user-id'];

      let userObjectId: mongoose.Types.ObjectId | null = null;

      if (rawUserId) {
        const userDoc = await findUserByAnyId(rawUserId);
        if (userDoc) {
          userObjectId = userDoc._id as mongoose.Types.ObjectId;
        } else if (mongoose.Types.ObjectId.isValid(String(rawUserId)) && String(rawUserId).length === 24) {
          userObjectId = new mongoose.Types.ObjectId(String(rawUserId));
        }
      }

      const orConditions: any[] = [
        { visibility: 'public' },
        { visibility: { $exists: false } },
        { visibility: null },
      ];

      if (userObjectId) {
        orConditions.push(
          { visibility: 'private', allowedUsers: userObjectId }
        );
      }

      query.$or = orConditions;
    }

    const items = await StoreItem.find(query)
      .populate('allowedUsers', '_id userId username fullName avatar email')
      .sort({ order: 1, createdAt: -1 });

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
    const item = await StoreItem.findById(req.params.id)
      .populate('allowedUsers', '_id userId username fullName avatar email');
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
      visibility = 'public',
      allowedUsers = [],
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

    // If image is a base64 string, upload to Cloudinary so mobile gets a fast, lightweight URL
    let finalImage = image.trim();
    if (finalImage.startsWith('data:') && isCloudinaryConfigured()) {
      try {
        const cloudRes = await uploadBase64ToCloudinary(finalImage, `store/${category}`, [{ format: 'png' }]);
        if (cloudRes && (cloudRes.secureUrl || cloudRes.url)) {
          finalImage = cloudRes.secureUrl || cloudRes.url;
        }
      } catch (err) {
        console.error('Failed to upload base64 image to Cloudinary in createStoreItem:', err);
      }
    }

    // Process allowedUsers if private
    let processedAllowedUsers: mongoose.Types.ObjectId[] = [];
    if (visibility === 'private' && Array.isArray(allowedUsers)) {
      const resolvedList = await Promise.all(
        allowedUsers.map((u: any) => resolveToObjectId(u))
      );
      processedAllowedUsers = resolvedList.filter((id): id is mongoose.Types.ObjectId => Boolean(id));
    }

    const count = await StoreItem.countDocuments({ category });
    const newItem = new StoreItem({
      name: name.trim(),
      category: category as StoreCategory,
      image: finalImage,
      previewUrl: previewUrl ? previewUrl.trim() : '',
      price: Math.max(0, Number(price) || 0),
      validityDays: Number(validityDays) || 30,
      badge: badge ? badge.trim() : '',
      status,
      visibility: visibility === 'private' ? 'private' : 'public',
      allowedUsers: processedAllowedUsers,
      order: order !== undefined && order !== null ? Number(order) : count + 1,
      description: description ? description.trim() : '',
    });

    await newItem.save();
    await newItem.populate('allowedUsers', '_id userId username fullName avatar email');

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
    if (updateData.image) {
      updateData.image = updateData.image.trim();
      if (updateData.image.startsWith('data:') && isCloudinaryConfigured()) {
        try {
          const cat = updateData.category || 'general';
          const cloudRes = await uploadBase64ToCloudinary(updateData.image, `store/${cat}`, [{ format: 'png' }]);
          if (cloudRes && (cloudRes.secureUrl || cloudRes.url)) {
            updateData.image = cloudRes.secureUrl || cloudRes.url;
          }
        } catch (err) {
          console.error('Failed to upload base64 image to Cloudinary in updateStoreItem:', err);
        }
      }
    }
    if (updateData.previewUrl !== undefined) updateData.previewUrl = updateData.previewUrl.trim();
    if (updateData.badge !== undefined) updateData.badge = updateData.badge.trim();
    if (updateData.description !== undefined) updateData.description = updateData.description.trim();
    if (updateData.price !== undefined) updateData.price = Math.max(0, Number(updateData.price) || 0);
    if (updateData.validityDays !== undefined) updateData.validityDays = Number(updateData.validityDays) || 30;
    if (updateData.visibility !== undefined) {
      updateData.visibility = updateData.visibility === 'private' ? 'private' : 'public';
    }
    if (updateData.allowedUsers !== undefined) {
      if (Array.isArray(updateData.allowedUsers)) {
        const resolvedList = await Promise.all(
          updateData.allowedUsers.map((u: any) => resolveToObjectId(u))
        );
        updateData.allowedUsers = resolvedList.filter((id): id is mongoose.Types.ObjectId => Boolean(id));
      } else {
        updateData.allowedUsers = [];
      }
    }

    const item = await StoreItem.findByIdAndUpdate(req.params.id, updateData, { new: true })
      .populate('allowedUsers', '_id userId username fullName avatar email');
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
    const isAdmin = (req as any).user?.role === 'admin' || (req as any).user?.role === 'superadmin';
    const effectiveUserId =
      (isAdmin ? userId : null) ||
      (req as any).user?.id ||
      (req as any).user?._id ||
      userId ||
      req.headers['x-user-id'];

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

    const user = await findUserByAnyId(effectiveUserId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    // Check item visibility (if private, only designated allowedUsers can purchase)
    if (item.visibility === 'private' && Array.isArray(item.allowedUsers)) {
      const isAllowed = item.allowedUsers.some(
        (uId: any) =>
          uId.toString() === user._id.toString() ||
          (user.id && uId.toString() === user.id.toString()) ||
          (user.userId && uId.toString() === String(user.userId))
      );
      if (!isAllowed) {
        res.status(403).json({
          success: false,
          message: 'This exclusive item is reserved for specific users only.',
        });
        return;
      }
    }

    // Atomic coin balance deduction to prevent concurrent store purchase races
    const chargedUser = await User.findOneAndUpdate(
      { _id: user._id, coins: { $gte: item.price } },
      { $inc: { coins: -item.price } },
      { new: true }
    );
    if (!chargedUser) {
      res.status(400).json({
        success: false,
        message: `Insufficient coins. You have ${user.coins || 0} coins, but this item costs ${item.price} coins.`,
      });
      return;
    }

    user.coins = chargedUser.coins;

    const validityDays = Number(item.validityDays) || 30;
    const now = new Date();

    if (!user.inventory) {
      user.inventory = [];
    }

    // Check if user already owns this item
    const existingIndex = user.inventory.findIndex((inv) => inv.itemId === item._id.toString());
    let newExpiresAt: Date;

    if (existingIndex > -1) {
      const existing = user.inventory[existingIndex];
      const baseDate = (existing.expiresAt && new Date(existing.expiresAt) > now)
        ? new Date(existing.expiresAt)
        : now;
      newExpiresAt = new Date(baseDate.getTime() + validityDays * 24 * 60 * 60 * 1000);
      user.inventory[existingIndex].expiresAt = newExpiresAt;
      user.inventory[existingIndex].name = item.name;
      user.inventory[existingIndex].image = item.image;
      user.inventory[existingIndex].previewUrl = item.previewUrl || '';
    } else {
      newExpiresAt = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000);
      user.inventory.push({
        itemId: item._id.toString(),
        name: item.name,
        category: item.category,
        image: item.image,
        previewUrl: item.previewUrl || '',
        purchasedAt: now,
        expiresAt: newExpiresAt,
      });
    }

    // Auto-equip if nothing is currently equipped in this category
    if (item.category === 'avatar_frame' && (!user.equippedFrame || !user.equippedFrame.image)) {
      user.equippedFrame = {
        id: item._id.toString(),
        name: item.name,
        image: item.image,
      };
    } else if (item.category === 'entry_effect' && (!user.equippedEntryEffect || !user.equippedEntryEffect.image)) {
      user.equippedEntryEffect = {
        id: item._id.toString(),
        name: item.name,
        image: item.image,
        previewUrl: item.previewUrl || '',
      };
    } else if (item.category === 'theme' && (!user.equippedTheme || !user.equippedTheme.image)) {
      user.equippedTheme = {
        id: item._id.toString(),
        name: item.name,
        image: item.image,
      };
    } else if (item.category === 'chat_bubble' && (!user.equippedChatBubble || !user.equippedChatBubble.image)) {
      user.equippedChatBubble = {
        id: item._id.toString(),
        name: item.name,
        image: item.image,
      };
    } else if (item.category === 'special_badge' && (!user.equippedSpecialBadge || !user.equippedSpecialBadge.image)) {
      user.equippedSpecialBadge = {
        id: item._id.toString(),
        name: item.name,
        image: item.image,
      };
    }

    await user.save();

    await StoreItem.findByIdAndUpdate(item._id, { $inc: { salesCount: 1 } });

    res.status(200).json({
      success: true,
      message: `Successfully purchased ${item.name}!`,
      data: {
        item: {
          id: item._id.toString(),
          name: item.name,
          category: item.category,
          image: item.image,
          validityDays: item.validityDays,
        },
        remainingCoins: user.coins,
        equippedFrame: user.equippedFrame,
        equippedEntryEffect: user.equippedEntryEffect,
        equippedTheme: user.equippedTheme,
        equippedChatBubble: user.equippedChatBubble,
        equippedSpecialBadge: user.equippedSpecialBadge,
        inventory: user.inventory,
      },
    });
  } catch (error: any) {
    console.error('Error purchasing store item:', error);
    res.status(500).json({ success: false, message: error.message || 'Purchase failed' });
  }
};

/**
 * Get user's purchased items / backpack inventory
 * GET /api/store/my-items
 */
export const getMyItems = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId =
      (req as any).user?.id ||
      (req as any).user?._id ||
      req.headers['x-user-id'] ||
      req.query.userId ||
      req.query.displayUserId;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const user = await findUserByAnyId(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const now = new Date();
    const inventory = (user.inventory || []).map((invItem) => {
      const isExpired = invItem.expiresAt ? new Date(invItem.expiresAt) < now : false;
      const remainingMs = invItem.expiresAt ? new Date(invItem.expiresAt).getTime() - now.getTime() : 0;
      const remainingDays = Math.max(0, Math.ceil(remainingMs / (1000 * 60 * 60 * 24)));
      return {
        ...((invItem as any).toObject ? (invItem as any).toObject() : invItem),
        isExpired,
        remainingDays,
      };
    });

    // Auto-unequip frame or badge if expired
    if (user.equippedFrame && user.equippedFrame.id) {
      const frameInInv = inventory.find((i) => i.itemId === user.equippedFrame?.id);
      if (frameInInv && frameInInv.isExpired) {
        user.equippedFrame = null;
        await user.save();
      }
    }
    if (user.equippedSpecialBadge && user.equippedSpecialBadge.id) {
      const badgeInInv = inventory.find((i) => i.itemId === user.equippedSpecialBadge?.id);
      if (badgeInInv && badgeInInv.isExpired) {
        user.equippedSpecialBadge = null;
        await user.save();
      }
    }

    res.status(200).json({
      success: true,
      data: {
        inventory,
        equippedFrame: user.equippedFrame || null,
        equippedEntryEffect: user.equippedEntryEffect || null,
        equippedTheme: user.equippedTheme || null,
        equippedChatBubble: user.equippedChatBubble || null,
        equippedSpecialBadge: user.equippedSpecialBadge || null,
      },
    });
  } catch (error: any) {
    console.error('Error fetching user store items:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to fetch items' });
  }
};

/**
 * Equip or unequip an owned item
 * POST /api/store/equip
 */
export const equipStoreItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId, category, action } = req.body;
    const userId =
      (req as any).user?.id ||
      (req as any).user?._id ||
      req.headers['x-user-id'] ||
      req.body.userId;

    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }
    if (!category) {
      res.status(400).json({ success: false, message: 'Category is required' });
      return;
    }

    const user = await findUserByAnyId(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    // Action: unequip
    if (action === 'unequip' || !itemId) {
      if (category === 'avatar_frame') user.equippedFrame = null;
      else if (category === 'entry_effect') user.equippedEntryEffect = null;
      else if (category === 'theme') user.equippedTheme = null;
      else if (category === 'chat_bubble') user.equippedChatBubble = null;
      else if (category === 'special_badge') user.equippedSpecialBadge = null;

      await user.save();
      res.status(200).json({
        success: true,
        message: 'Item unequipped successfully',
        data: {
          equippedFrame: user.equippedFrame || null,
          equippedEntryEffect: user.equippedEntryEffect || null,
          equippedTheme: user.equippedTheme || null,
          equippedChatBubble: user.equippedChatBubble || null,
          equippedSpecialBadge: user.equippedSpecialBadge || null,
        },
      });
      return;
    }

    // Action: equip -> verify ownership and validity
    const inventoryItem = (user.inventory || []).find((inv) => inv.itemId === itemId);
    if (!inventoryItem) {
      res.status(400).json({ success: false, message: 'You do not own this item' });
      return;
    }

    if (inventoryItem.expiresAt && new Date(inventoryItem.expiresAt) < new Date()) {
      res.status(400).json({ success: false, message: 'This item has expired. Please purchase it again.' });
      return;
    }

    if (category === 'avatar_frame') {
      user.equippedFrame = {
        id: inventoryItem.itemId,
        name: inventoryItem.name,
        image: inventoryItem.image,
      };
    } else if (category === 'entry_effect') {
      user.equippedEntryEffect = {
        id: inventoryItem.itemId,
        name: inventoryItem.name,
        image: inventoryItem.image,
        previewUrl: inventoryItem.previewUrl,
      };
    } else if (category === 'theme') {
      user.equippedTheme = {
        id: inventoryItem.itemId,
        name: inventoryItem.name,
        image: inventoryItem.image,
      };
    } else if (category === 'chat_bubble') {
      user.equippedChatBubble = {
        id: inventoryItem.itemId,
        name: inventoryItem.name,
        image: inventoryItem.image,
      };
    } else if (category === 'special_badge') {
      user.equippedSpecialBadge = {
        id: inventoryItem.itemId,
        name: inventoryItem.name,
        image: inventoryItem.image,
      };
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: `Successfully equipped ${inventoryItem.name}!`,
      data: {
        equippedFrame: user.equippedFrame || null,
        equippedEntryEffect: user.equippedEntryEffect || null,
        equippedTheme: user.equippedTheme || null,
        equippedChatBubble: user.equippedChatBubble || null,
        equippedSpecialBadge: user.equippedSpecialBadge || null,
      },
    });
  } catch (error: any) {
    console.error('Error equipping store item:', error);
    res.status(500).json({ success: false, message: error.message || 'Failed to equip item' });
  }
};

