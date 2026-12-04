import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Reaction } from '../models/Reaction';
import { SuggestedMessage } from '../models/SuggestedMessage';
import { GiftCategory } from '../models/GiftCategory';
import { Gift } from '../models/Gift';

/* ==========================================================================
   Gift Categories Controllers (Clean Real Data - No Dummy Seed)
   ========================================================================== */

export const getGiftCategories = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search } = req.query;
    const query: Record<string, any> = {};
    if (status && status !== 'all') query.status = status;
    if (search) {
      query.name = new RegExp(String(search).trim(), 'i');
    }

    const categories = await GiftCategory.find(query).sort({ order: 1, createdAt: -1 });

    // Calculate live gift counts for each category
    const giftCounts = await Gift.aggregate([
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(giftCounts.map((g) => [g._id?.toString(), g.count]));

    const result = categories.map((cat) => {
      const cObj = cat.toObject();
      return {
        ...cObj,
        id: cat._id.toString(),
        giftCount: countMap.get(cat._id.toString()) || cObj.giftCount || 0,
      };
    });

    res.status(200).json({ success: true, data: result });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getGiftCategoryById = async (req: Request, res: Response): Promise<void> => {
  try {
    const category = await GiftCategory.findById(req.params.id);
    if (!category) {
      res.status(404).json({ success: false, message: 'Gift category not found' });
      return;
    }
    const count = await Gift.countDocuments({ categoryId: category._id });
    res.status(200).json({
      success: true,
      data: {
        ...category.toObject(),
        id: category._id.toString(),
        giftCount: count,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createGiftCategory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, image } = req.body;
    if (!name || !name.trim()) {
      res.status(400).json({ success: false, message: 'Category name is required' });
      return;
    }

    const cleanName = name.trim();
    const existing = await GiftCategory.findOne({
      name: { $regex: new RegExp(`^${cleanName}$`, 'i') },
    });

    if (existing) {
      res.status(400).json({ success: false, message: 'A category with this name already exists' });
      return;
    }

    const count = await GiftCategory.countDocuments();

    const category = new GiftCategory({
      name: cleanName,
      image: (image || '').trim(),
      order: count + 1,
      status: 'active',
    });

    await category.save();

    res.status(201).json({
      success: true,
      data: {
        ...category.toObject(),
        id: category._id.toString(),
        giftCount: 0,
      },
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateGiftCategory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, image, status } = req.body;
    const updateData: Record<string, any> = {};

    if (name !== undefined) updateData.name = name.trim();
    if (image !== undefined) updateData.image = image.trim();
    if (status !== undefined) updateData.status = status;

    if (updateData.name) {
      const existing = await GiftCategory.findOne({
        _id: { $ne: req.params.id },
        name: { $regex: new RegExp(`^${updateData.name}$`, 'i') },
      });
      if (existing) {
        res.status(400).json({ success: false, message: 'Another category with this name already exists' });
        return;
      }
    }

    const category = await GiftCategory.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!category) {
      res.status(404).json({ success: false, message: 'Gift category not found' });
      return;
    }

    const count = await Gift.countDocuments({ categoryId: category._id });

    res.status(200).json({
      success: true,
      data: {
        ...category.toObject(),
        id: category._id.toString(),
        giftCount: count,
      },
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteGiftCategory = async (req: Request, res: Response): Promise<void> => {
  try {
    const category = await GiftCategory.findByIdAndDelete(req.params.id);
    if (!category) {
      res.status(404).json({ success: false, message: 'Gift category not found' });
      return;
    }
    // Delete or unassign gifts under this category
    await Gift.deleteMany({ categoryId: req.params.id });

    res.status(200).json({ success: true, message: 'Gift category and related gifts deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Gifts Controllers (Clean Real Data - No Dummy Seed)
   ========================================================================== */

export const getGifts = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, status, search } = req.query;
    const query: Record<string, any> = {};

    if (category && category !== 'all') {
      const categoryStr = String(category).trim();
      const orConditions: any[] = [
        { categoryName: { $regex: new RegExp(`^${categoryStr}$`, 'i') } },
      ];

      if (mongoose.Types.ObjectId.isValid(categoryStr)) {
        orConditions.push({ categoryId: new mongoose.Types.ObjectId(categoryStr) });
      }

      // Also look up category by name to match its _id
      const matchingCats = await GiftCategory.find({
        name: { $regex: new RegExp(`^${categoryStr}$`, 'i') },
      });
      if (matchingCats.length > 0) {
        matchingCats.forEach((c) => {
          orConditions.push({ categoryId: c._id });
        });
      }

      query.$or = orConditions;
    }
    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      query.name = new RegExp(String(search).trim(), 'i');
    }

    const gifts = await Gift.find(query).populate('categoryId', 'name image').sort({ order: 1, createdAt: -1 });

    const formatted = gifts.map((g) => {
      const gObj = g.toObject();
      const popCat = g.categoryId as any;
      return {
        ...gObj,
        id: g._id.toString(),
        category: popCat?.name || gObj.categoryName || 'General',
        categoryId: popCat?._id?.toString() || gObj.categoryId?.toString(),
      };
    });

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching gifts:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getGiftById = async (req: Request, res: Response): Promise<void> => {
  try {
    const gift = await Gift.findById(req.params.id).populate('categoryId', 'name image');
    if (!gift) {
      res.status(404).json({ success: false, message: 'Gift not found' });
      return;
    }
    const popCat = gift.categoryId as any;
    res.status(200).json({
      success: true,
      data: {
        ...gift.toObject(),
        id: gift._id.toString(),
        category: popCat?.name || gift.categoryName || 'General',
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createGift = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      category,
      categoryId,
      coinPrice = 0,
      image,
      icon,
      animationUrl,
      soundUrl,
      duration,
      fileType = 'image',
      eventGift,
      limitedTime,
      status,
      images, // Optional array of image URLs for batch creation
    } = req.body;

    let finalCategoryId = categoryId;
    let finalCategoryName = category;

    if (!finalCategoryId && category) {
      const cat = await GiftCategory.findOne({ name: category });
      if (cat) {
        finalCategoryId = cat._id;
        finalCategoryName = cat.name;
      } else {
        const newCat = new GiftCategory({ name: category, status: 'active' });
        await newCat.save();
        finalCategoryId = newCat._id;
        finalCategoryName = newCat.name;
      }
    } else if (finalCategoryId) {
      const cat = await GiftCategory.findById(finalCategoryId);
      if (cat) finalCategoryName = cat.name;
    } else {
      // Default to first active category if none specified
      const defaultCat = await GiftCategory.findOne({ status: 'active' });
      if (defaultCat) {
        finalCategoryId = defaultCat._id;
        finalCategoryName = defaultCat.name;
      }
    }

    if (!finalCategoryId) {
      res.status(400).json({ success: false, message: 'Please select or create a gift category first' });
      return;
    }

    // Handle Batch creation if multiple images are provided
    if (Array.isArray(images) && images.length > 0) {
      const createdGifts = [];
      let count = await Gift.countDocuments();

      for (let i = 0; i < images.length; i++) {
        const imgUrl = images[i];
        const isGif = typeof imgUrl === 'string' && imgUrl.toLowerCase().endsWith('.gif');
        const isVideo = typeof imgUrl === 'string' && /\.(mp4|webm|mov|mkv|avi)(\?.*)?$/i.test(imgUrl);
        const detectedType = fileType === 'svga' ? 'svga' : (fileType === 'video' || isVideo) ? 'video' : isGif ? 'gif' : 'image';
        const giftName = name ? `${name} ${i + 1}` : `${finalCategoryName || 'Gift'} ${count + 1}`;

        const newGift = new Gift({
          name: giftName,
          categoryId: finalCategoryId,
          categoryName: finalCategoryName,
          coinPrice: Number(coinPrice) >= 0 ? Number(coinPrice) : 0,
          fileType: detectedType,
          image: imgUrl || '',
          icon: imgUrl || '',
          animationUrl: (detectedType === 'svga' || detectedType === 'video') ? imgUrl : (animationUrl || ''),
          soundUrl: soundUrl || '',
          duration: Math.max(1, Math.min(60, Number(duration) || 5)),
          eventGift: !!eventGift,
          limitedTime: !!limitedTime,
          order: ++count,
          status: status || 'active',
        });

        await newGift.save();
        createdGifts.push({
          ...newGift.toObject(),
          id: newGift._id.toString(),
          category: finalCategoryName,
        });
      }

      await GiftCategory.findByIdAndUpdate(finalCategoryId, { $inc: { giftCount: images.length } });

      res.status(201).json({
        success: true,
        message: `${createdGifts.length} gifts created successfully`,
        data: createdGifts[0],
        allCreated: createdGifts,
      });
      return;
    }

    // Single Gift creation
    const count = await Gift.countDocuments();
    const finalImage = image || icon || animationUrl || '';
    const isGif = typeof finalImage === 'string' && finalImage.toLowerCase().endsWith('.gif');
    const isVideo = fileType === 'video' ||
      (typeof (animationUrl || finalImage) === 'string' && /\.(mp4|webm|mov|mkv|avi)(\?.*)?$/i.test(animationUrl || finalImage));
    const isSvga = fileType === 'svga' || (typeof finalImage === 'string' && finalImage.toLowerCase().endsWith('.svga'));
    const detectedType = isSvga ? 'svga' : isVideo ? 'video' : isGif ? 'gif' : (fileType || 'image');

    const giftName = (name && name.trim()) || (isSvga ? `SVGA ${finalCategoryName || 'Gift'}` : isVideo ? `Video ${finalCategoryName || 'Gift'}` : `${finalCategoryName || 'Gift'} ${count + 1}`);

    const gift = new Gift({
      name: giftName,
      categoryId: finalCategoryId,
      categoryName: finalCategoryName,
      coinPrice: Number(coinPrice) >= 0 ? Number(coinPrice) : 0,
      fileType: detectedType,
      image: finalImage,
      icon: finalImage,
      animationUrl: (isSvga || isVideo) ? (animationUrl || finalImage) : (animationUrl || ''),
      soundUrl: soundUrl || '',
      duration: Math.max(1, Math.min(60, Number(duration) || 5)),
      eventGift: !!eventGift,
      limitedTime: !!limitedTime,
      order: count + 1,
      status: status || 'active',
    });

    await gift.save();

    // Increment category gift count
    if (finalCategoryId) {
      await GiftCategory.findByIdAndUpdate(finalCategoryId, { $inc: { giftCount: 1 } });
    }

    res.status(201).json({
      success: true,
      data: {
        ...gift.toObject(),
        id: gift._id.toString(),
        category: finalCategoryName,
      },
    });
  } catch (error: any) {
    console.error('Error creating gift:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateGift = async (req: Request, res: Response): Promise<void> => {
  try {
    const gift = await Gift.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!gift) {
      res.status(404).json({ success: false, message: 'Gift not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...gift.toObject(),
        id: gift._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteGift = async (req: Request, res: Response): Promise<void> => {
  try {
    const gift = await Gift.findByIdAndDelete(req.params.id);
    if (!gift) {
      res.status(404).json({ success: false, message: 'Gift not found' });
      return;
    }
    // Decrement category gift count
    if (gift.categoryId) {
      await GiftCategory.findByIdAndUpdate(gift.categoryId, { $inc: { giftCount: -1 } });
    }
    res.status(200).json({ success: true, message: 'Gift deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Reactions Controllers
   ========================================================================== */

export const getReactions = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (search) {
      query.name = new RegExp(String(search).trim(), 'i');
    }

    const reactions = await Reaction.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = reactions.map((r) => ({
      ...r.toObject(),
      id: r._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching reactions:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getReactionById = async (req: Request, res: Response): Promise<void> => {
  try {
    const reaction = await Reaction.findById(req.params.id);
    if (!reaction) {
      res.status(404).json({ success: false, message: 'Reaction not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...reaction.toObject(),
        id: reaction._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createReaction = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, image, iconUrl, emoji, animationType, duration, soundUrl, status, order } = req.body;
    const finalImage = (image || iconUrl || '').trim();
    const count = await Reaction.countDocuments();

    const reaction = new Reaction({
      name: name?.trim() || `Reaction ${count + 1}`,
      image: finalImage,
      iconUrl: finalImage,
      emoji: emoji || '',
      animationType: animationType || 'floating',
      duration: Number(duration) > 0 ? Number(duration) : 3,
      soundUrl: soundUrl || '',
      status: status || 'active',
      order: order !== undefined ? Number(order) : count + 1,
    });

    await reaction.save();
    res.status(201).json({
      success: true,
      data: {
        ...reaction.toObject(),
        id: reaction._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating reaction:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateReaction = async (req: Request, res: Response): Promise<void> => {
  try {
    const updateData: any = { ...req.body };
    if (updateData.image || updateData.iconUrl) {
      const finalImage = (updateData.image || updateData.iconUrl || '').trim();
      updateData.image = finalImage;
      updateData.iconUrl = finalImage;
    }
    if (updateData.name) {
      updateData.name = updateData.name.trim();
    }

    const reaction = await Reaction.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!reaction) {
      res.status(404).json({ success: false, message: 'Reaction not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...reaction.toObject(),
        id: reaction._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating reaction:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteReaction = async (req: Request, res: Response): Promise<void> => {
  try {
    const reaction = await Reaction.findByIdAndDelete(req.params.id);
    if (!reaction) {
      res.status(404).json({ success: false, message: 'Reaction not found' });
      return;
    }
    res.status(200).json({ success: true, message: 'Reaction deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting reaction:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/* ==========================================================================
   Suggested Messages Controllers
   ========================================================================== */

export const getSuggestedMessages = async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, target, status, search } = req.query;
    const query: Record<string, any> = {};
    if (category && category !== 'all') query.category = category;
    if (target && target !== 'all') query.target = target;
    if (status && status !== 'all') query.status = status;
    if (search) {
      query.$or = [
        { text: new RegExp(String(search).trim(), 'i') },
        { textBn: new RegExp(String(search).trim(), 'i') },
      ];
    }

    const messages = await SuggestedMessage.find(query).sort({ order: 1, createdAt: -1 });
    const formatted = messages.map((m) => ({
      ...m.toObject(),
      id: m._id.toString(),
      message: m.text,
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching suggested messages:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getSuggestedMessageById = async (req: Request, res: Response): Promise<void> => {
  try {
    const message = await SuggestedMessage.findById(req.params.id);
    if (!message) {
      res.status(404).json({ success: false, message: 'Message not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...message.toObject(),
        id: message._id.toString(),
        message: message.text,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createSuggestedMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const { text, message, textBn, category, target, status, order } = req.body;
    const finalMsg = (text || message || '').trim();

    if (!finalMsg) {
      res.status(400).json({ success: false, message: 'Message content is required' });
      return;
    }

    const count = await SuggestedMessage.countDocuments();
    const suggestedMessage = new SuggestedMessage({
      text: finalMsg,
      textBn: (textBn || '').trim(),
      category: category || 'general',
      target: target || 'all',
      status: status || 'active',
      order: order !== undefined ? Number(order) : count + 1,
    });

    await suggestedMessage.save();
    res.status(201).json({
      success: true,
      data: {
        ...suggestedMessage.toObject(),
        id: suggestedMessage._id.toString(),
        message: suggestedMessage.text,
      },
    });
  } catch (error: any) {
    console.error('Error creating suggested message:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const updateSuggestedMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const updateData: any = { ...req.body };
    if (updateData.text || updateData.message) {
      updateData.text = (updateData.text || updateData.message).trim();
    }
    if (updateData.textBn !== undefined) {
      updateData.textBn = String(updateData.textBn).trim();
    }

    const message = await SuggestedMessage.findByIdAndUpdate(req.params.id, updateData, { new: true });
    if (!message) {
      res.status(404).json({ success: false, message: 'Message not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...message.toObject(),
        id: message._id.toString(),
        message: message.text,
      },
    });
  } catch (error: any) {
    console.error('Error updating suggested message:', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const deleteSuggestedMessage = async (req: Request, res: Response): Promise<void> => {
  try {
    const message = await SuggestedMessage.findByIdAndDelete(req.params.id);
    if (!message) {
      res.status(404).json({ success: false, message: 'Message not found' });
      return;
    }
    res.status(200).json({ success: true, message: 'Message deleted successfully' });
  } catch (error: any) {
    console.error('Error deleting suggested message:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};
