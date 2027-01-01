import { activeEntryEffect, validateEntryEffectMedia } from '../utils/entryEffect';
import { RoomActionError } from '../utils/roomActionError';
import { commitRoomPayment, roomPaymentRequestId } from '../services/roomPaymentService';
import { WalletTransaction } from '../models/WalletTransaction';
import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { StoreItem, StoreCategory } from '../models/StoreItem';
import { User } from '../models/User';
import { getRequestBaseUrl, isStorageConfigured, uploadBase64ToStorage } from '../config/storage';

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
export const getStoreItems = async (req: Request, res: Response, employeeCategory?: string): Promise<void> => {
  try {
    const { status, search, userId, displayUserId } = req.query;
    const category = employeeCategory ?? req.query.category;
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
      !!employeeCategory ||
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

    const storeItems = StoreItem.find(query).sort({ order: 1, createdAt: -1 });
    const items = await (employeeCategory
      ? storeItems.select('-allowedUsers')
      : storeItems.populate('allowedUsers', '_id userId username fullName avatar email'));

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
    const entryMedia = category === 'entry_effect' ? validateEntryEffectMedia(req.body) : undefined;
    if (!entryMedia && (typeof image !== 'string' || !image.trim())) {
      res.status(400).json({ success: false, message: 'Item image is required' });
      return;
    }
    const days = parseStoreValidity(validityDays);
    let finalImage = entryMedia?.posterUrl || entryMedia?.url || image.trim();
    if (!entryMedia && finalImage.startsWith('data:') && isStorageConfigured()) {
      try {
        const cloudRes = await uploadBase64ToStorage(finalImage, `store/${category}`, [{ format: 'png' }], getRequestBaseUrl(req));
        if (cloudRes && (cloudRes.secureUrl || cloudRes.url)) {
          finalImage = cloudRes.secureUrl || cloudRes.url;
        }
      } catch (err) {
        console.error('Failed to upload base64 image to storage in createStoreItem:', err);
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
      previewUrl: entryMedia
        ? (entryMedia.type === 'video' ? entryMedia.url : '')
        : (typeof previewUrl === 'string' ? previewUrl.trim() : ''),
      entryMedia,
      price: parseStorePrice(price),
      validityDays: days,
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
    if (error instanceof RoomActionError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error('Error creating store item:', error);
    res.status(400).json({ success: false, message: error.message || 'Failed to create store item' });
  }
};

/**
 * Update store item
 * PUT /api/store/items/:id
 */
export const updateStoreItem = async (req: Request, res: Response, employeeCategory?: string): Promise<void> => {
  try {
    const filter = employeeCategory ? { _id: req.params.id, category: employeeCategory } : { _id: req.params.id };
    const existingItem = await StoreItem.findOne(filter);
    if (!existingItem) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }
    const editable = ['name', 'image', 'previewUrl', 'entryMedia', 'price', 'validityDays', 'badge', 'order', 'status', 'description'];
    const updateData: any = employeeCategory
      ? Object.fromEntries(Object.entries(req.body).filter(([key]) => editable.includes(key)))
      : { ...req.body };
    if ((updateData.category ?? existingItem.category) === 'entry_effect') {
      const changesMedia = ['entryMedia', 'image', 'previewUrl'].some(key => key in updateData);
      if (changesMedia || existingItem.category !== 'entry_effect') {
        const source = { ...existingItem.toObject(), ...updateData };
        if (!('entryMedia' in updateData) && changesMedia) source.entryMedia = undefined;
        const media = validateEntryEffectMedia(source);
        updateData.entryMedia = media;
        updateData.image = media.posterUrl || media.url;
        updateData.previewUrl = media.type === 'video' ? media.url : '';
      }
    }
    if (updateData.name) updateData.name = updateData.name.trim();
    if (updateData.image) {
      updateData.image = updateData.image.trim();
      if (updateData.image.startsWith('data:') && isStorageConfigured()) {
        try {
          const cat = updateData.category || 'general';
          const cloudRes = await uploadBase64ToStorage(updateData.image, `store/${cat}`, [{ format: 'png' }], getRequestBaseUrl(req));
          if (cloudRes && (cloudRes.secureUrl || cloudRes.url)) {
            updateData.image = cloudRes.secureUrl || cloudRes.url;
          }
        } catch (err) {
          console.error('Failed to upload base64 image to storage in updateStoreItem:', err);
        }
      }
    }
    if (updateData.previewUrl !== undefined) updateData.previewUrl = updateData.previewUrl.trim();
    if (updateData.badge !== undefined) updateData.badge = updateData.badge.trim();
    if (updateData.description !== undefined) updateData.description = updateData.description.trim();
    if (updateData.price !== undefined) updateData.price = parseStorePrice(updateData.price);
    if (updateData.validityDays !== undefined) updateData.validityDays = parseStoreValidity(updateData.validityDays);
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

    const update = StoreItem.findOneAndUpdate(filter, updateData, { new: true, runValidators: true });
    const item = await (employeeCategory
      ? update.select('-allowedUsers')
      : update.populate('allowedUsers', '_id userId username fullName avatar email'));
    if (!item) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }

    if (item.category === 'avatar_frame' && updateData.image !== undefined) {
      const id = item._id.toString();
      await User.updateMany(
        { 'inventory.itemId': id },
        { $set: { 'inventory.$[frame].image': item.image } },
        { arrayFilters: [{ 'frame.itemId': id, 'frame.category': 'avatar_frame' }] }
      );
      await User.updateMany(
        { 'equippedFrame.id': id },
        { $set: { 'equippedFrame.image': item.image } }
      );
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
    if (error instanceof RoomActionError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error('Error updating store item:', error);
    res.status(400).json({ success: false, message: error.message || 'Failed to update store item' });
  }
};

/**
 * Delete store item
 * DELETE /api/store/items/:id
 */
export const deleteStoreItem = async (req: Request, res: Response, employeeCategory?: string): Promise<void> => {
  try {
    const item = await StoreItem.findOneAndDelete(employeeCategory ? { _id: req.params.id, category: employeeCategory } : { _id: req.params.id });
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
export const toggleStoreItemStatus = async (req: Request, res: Response, employeeCategory?: string): Promise<void> => {
  try {
    const filter = employeeCategory ? { _id: req.params.id, category: employeeCategory } : { _id: req.params.id };
    const item = employeeCategory
      ? await StoreItem.findOneAndUpdate(filter, [
          { $set: { status: { $cond: [{ $eq: ['$status', 'active'] }, 'inactive', 'active'] } } },
        ], { new: true }).select('-allowedUsers')
      : await StoreItem.findOne(filter);
    if (!item) {
      res.status(404).json({ success: false, message: 'Store item not found' });
      return;
    }

    if (!employeeCategory) {
      item.status = item.status === 'active' ? 'inactive' : 'active';
      await item.save();
    }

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
function parseStorePrice(value: unknown): number {
  const price = Number(value);
  if (!Number.isSafeInteger(price) || price < 0) {
    throw new RoomActionError(400, 'Price must be a whole number of coins');
  }
  return price;
}

function parseStoreValidity(value: unknown): number {
  const days = value == null || value === '' ? 30 : Number(value);
  if (!Number.isSafeInteger(days) || days < 0 || days > 36500) {
    throw new RoomActionError(400, 'Validity must be a whole number of days. Use 0 for permanent.');
  }
  return days;
}

export const purchaseStoreItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const { itemId } = req.body;
    const auth = (req as any).user;
    const isAdmin = auth?.role === 'admin' || auth?.role === 'superadmin';
    const effectiveUserId = (isAdmin ? req.body.userId : null) || auth?.id;
    if (!effectiveUserId) throw new RoomActionError(401, 'Authentication required');
    if (!mongoose.isValidObjectId(itemId)) throw new RoomActionError(400, 'Select a valid store item');
    const buyer = await findUserByAnyId(effectiveUserId);
    if (!buyer) throw new RoomActionError(404, 'User not found');
    const requestId = roomPaymentRequestId(req.body.requestId);
    const { result, replayed } = await commitRoomPayment(
      ['store-purchase', String(buyer._id), requestId], [String(itemId)], async session => {
        const item = await StoreItem.findById(itemId).session(session);
        if (!item || item.status !== 'active') throw new RoomActionError(404, 'Item not found or inactive');
        if (item.visibility === 'private' && !item.allowedUsers.some(id => String(id) === String(buyer._id))) {
          throw new RoomActionError(403, 'This item is reserved for specific users');
        }
        if (!Number.isSafeInteger(item.price) || item.price < 0) {
          throw new RoomActionError(409, 'The item price is invalid');
        }
        const media = item.category === 'entry_effect' ? validateEntryEffectMedia(item) : undefined;
        const user = await User.findOneAndUpdate(
          { _id: buyer._id, coins: { $gte: item.price } },
          { $inc: { coins: -item.price } },
          { new: true, session },
        );
        if (!user) throw new RoomActionError(400, 'Insufficient coins');
        const now = new Date();
        const days = parseStoreValidity(item.validityDays);
        user.inventory ??= [];
        const owned = user.inventory.find(entry => entry.itemId === String(item._id));
        if (owned?.expiresAt === null) {
          throw new RoomActionError(409, 'You already own this item permanently');
        }
        const expiry = owned?.expiresAt && owned.expiresAt > now ? owned.expiresAt : now;
        const expiresAt = days === 0
          ? null : new Date(expiry.getTime() + days * 86_400_000);
        const inventoryItem = {
          itemId: String(item._id), name: item.name, category: item.category, image: item.image,
          previewUrl: item.previewUrl || '', entryMedia: media, purchasedAt: owned?.purchasedAt || now, expiresAt,
        };
        if (owned) Object.assign(owned, inventoryItem);
        else user.inventory.push(inventoryItem);

        const equipped = { id: String(item._id), name: item.name, image: item.image };
        if (item.category === 'avatar_frame' && !user.equippedFrame?.image) {
          user.equippedFrame = equipped;
        } else if (item.category === 'entry_effect') {
          if (user.equippedEntryEffect?.id === equipped.id ||
              !activeEntryEffect(user.equippedEntryEffect?.id, user.inventory, now)) {
            user.equippedEntryEffect = { ...equipped, previewUrl: item.previewUrl, entryMedia: media };
          }
        } else if (item.category === 'theme' && !user.equippedTheme?.image) {
          user.equippedTheme = equipped;
        } else if (item.category === 'chat_bubble' && !user.equippedChatBubble?.image) {
          user.equippedChatBubble = equipped;
        } else if (item.category === 'special_badge' && !user.equippedSpecialBadge?.image) {
          user.equippedSpecialBadge = equipped;
        }
        await user.save({ session });
        await StoreItem.updateOne({ _id: item._id }, { $inc: { salesCount: 1 } }, { session });
        await new WalletTransaction({
          userId: user._id, userName: user.username, userNumericId: String(user.userId ?? ''),
          walletType: 'coin', transactionType: 'store_purchase', title: 'Purchased ' + item.name,
          amount: item.price, isPositive: false, balanceBefore: user.coins + item.price,
          balanceAfter: user.coins, status: 'completed', referenceId: requestId,
          metadata: { itemId: String(item._id), category: item.category },
        }).save({ session });
        return {
          item: { ...equipped, category: item.category, validityDays: days, entryMedia: media, salesCount: item.salesCount + 1 },
          remainingCoins: user.coins,
          equippedFrame: user.equippedFrame,
          equippedEntryEffect: activeEntryEffect(user.equippedEntryEffect?.id, user.inventory, now),
          equippedTheme: user.equippedTheme, equippedChatBubble: user.equippedChatBubble,
          equippedSpecialBadge: user.equippedSpecialBadge, inventory: user.inventory,
        };
      }
    );
    const currentBuyer = replayed ? await User.findById(buyer._id).select('coins').lean() : null;
    res.json({
      success: true, message: 'Item purchased',
      data: { ...result, remainingCoins: currentBuyer?.coins ?? result.remainingCoins },
    });
  } catch (error) {
    if (error instanceof RoomActionError) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error('Error purchasing store item:', error);
    res.status(500).json({ success: false, message: 'Purchase could not be completed' });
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

    // Older purchases contain snapshots; refresh their frame URL after an admin edit.
    const frameIds = (user.inventory || [])
      .filter((entry) => entry.category === 'avatar_frame' && mongoose.isValidObjectId(entry.itemId))
      .map((entry) => entry.itemId);
    const frames = frameIds.length
      ? await StoreItem.find({ _id: { $in: frameIds }, category: 'avatar_frame' }).select('image').lean()
      : [];
    const frameImages = new Map(frames.map((frame) => [String(frame._id), frame.image]));
    let frameChanged = false;
    for (const entry of user.inventory || []) {
      const image = entry.category === 'avatar_frame' ? frameImages.get(entry.itemId) : undefined;
      if (image && image !== entry.image) {
        entry.image = image;
        frameChanged = true;
      }
    }
    if (user.equippedFrame?.id) {
      const image = frameImages.get(user.equippedFrame.id);
      if (image && image !== user.equippedFrame.image) {
        user.equippedFrame.image = image;
        frameChanged = true;
      }
    }
    if (frameChanged) await user.save();

    const now = new Date();
    const inventory = (user.inventory || []).map((invItem) => {
      const isExpired = invItem.expiresAt ? new Date(invItem.expiresAt) <= now : false;
      const remainingMs = invItem.expiresAt ? new Date(invItem.expiresAt).getTime() - now.getTime() : 0;
      const remainingDays = Math.max(0, Math.ceil(remainingMs / (1000 * 60 * 60 * 24)));
      return {
        ...((invItem as any).toObject ? (invItem as any).toObject() : invItem),
        isExpired,
        isPermanent: invItem.expiresAt === null,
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
        equippedEntryEffect: activeEntryEffect(user.equippedEntryEffect?.id, user.inventory, now),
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

// Remove ownership and clear only matching equipment in the same user update.
export const deleteMyItem = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = (req as any).user?.id;
    const itemId = req.params.itemId;
    if (!mongoose.isObjectIdOrHexString(userId)) {
      res.status(401).json({ success: false, message: 'Sign in again to delete items.' });
      return;
    }
    if (!itemId?.trim()) {
      res.status(400).json({ success: false, message: 'Item ID required.' });
      return;
    }
    const user = await findUserByAnyId(userId);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found.' });
      return;
    }
    user.inventory ??= [];
    const index = user.inventory.findIndex((item) => item.itemId === itemId);
    if (index < 0) {
      res.status(404).json({ success: false, message: 'Item no longer in your collection.' });
      return;
    }
    if (user.equippedFrame?.id === itemId) user.equippedFrame = null;
    if (user.equippedEntryEffect?.id === itemId) user.equippedEntryEffect = null;
    if (user.equippedTheme?.id === itemId) user.equippedTheme = null;
    if (user.equippedSpecialBadge?.id === itemId) user.equippedSpecialBadge = null;
    if (user.equippedChatBubble?.id === itemId) user.equippedChatBubble = null;
    user.inventory.splice(index, 1);
    await user.save();
    res.json({ success: true, data: {
      inventory: user.inventory,
      equippedFrame: user.equippedFrame || null,
      equippedEntryEffect: activeEntryEffect(user.equippedEntryEffect?.id, user.inventory),
      equippedTheme: user.equippedTheme || null,
      equippedSpecialBadge: user.equippedSpecialBadge || null,
      equippedChatBubble: user.equippedChatBubble || null,
    } });
  } catch (error) {
    console.error('Error deleting owned store item:', error);
    res.status(500).json({ success: false, message: 'Could not delete item. Please try again.' });
  }
};

/**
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
    if (!['avatar_frame', 'entry_effect', 'theme', 'chat_bubble', 'special_badge'].includes(category)) {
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
          equippedEntryEffect: activeEntryEffect(user.equippedEntryEffect?.id, user.inventory),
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

    if (inventoryItem.category !== category) {
      res.status(400).json({ success: false, message: 'The item does not belong in this slot' });
      return;
    }
    if (inventoryItem.expiresAt && new Date(inventoryItem.expiresAt) <= new Date()) {
      res.status(400).json({ success: false, message: 'This item has expired. Please purchase it again.' });
      return;
    }

    if (category === 'avatar_frame') {
      const currentFrame = mongoose.isValidObjectId(inventoryItem.itemId)
        ? await StoreItem.findOne({ _id: inventoryItem.itemId, category: 'avatar_frame' }).select('image').lean()
        : null;
      if (currentFrame?.image) inventoryItem.image = currentFrame.image;
      user.equippedFrame = {
        id: inventoryItem.itemId,
        name: inventoryItem.name,
        image: inventoryItem.image,
      };
    } else if (category === 'entry_effect') {
      const equipped = activeEntryEffect(inventoryItem.itemId, user.inventory);
      if (!equipped) {
        res.status(400).json({ success: false, message: 'This effect needs supported media' });
        return;
      }
      user.equippedEntryEffect = equipped;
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
        equippedEntryEffect: activeEntryEffect(user.equippedEntryEffect?.id, user.inventory),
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
