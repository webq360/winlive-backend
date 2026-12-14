import { Request, Response } from 'express';
import { Level } from '../models/Level';

/* ==========================================================================
   Level CRUD Controllers
   ========================================================================== */

export const getLevels = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, search, sort = 'asc', type } = req.query;
    const andConditions: any[] = [];

    if (status && status !== 'all') {
      andConditions.push({ status });
    }
    if (type && ['wealth', 'charm'].includes(String(type).toLowerCase())) {
      const targetType = String(type).toLowerCase();
      if (targetType === 'wealth') {
        andConditions.push({
          $or: [{ type: 'wealth' }, { type: { $exists: false } }, { type: null }],
        });
      } else {
        andConditions.push({ type: 'charm' });
      }
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      andConditions.push({
        $or: [
          { name: searchRegex },
          { accessibleFunction: searchRegex },
        ],
      });
    }

    const query = andConditions.length > 0 ? { $and: andConditions } : {};

    const sortOrder = sort === 'desc' ? -1 : 1;
    const levels = await Level.find(query).sort({ coin: sortOrder, order: 1, createdAt: 1 });

    const formatted = levels.map((l) => ({
      ...l.toObject(),
      id: l._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching levels:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getLevelById = async (req: Request, res: Response): Promise<void> => {
  try {
    const level = await Level.findById(req.params.id);
    if (!level) {
      res.status(404).json({ success: false, message: 'Level not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...level.toObject(),
        id: level._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createLevel = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      coin,
      image,
      accessibleFunction,
      order,
      status,
      type = 'wealth',
    } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Level Name is required' });
      return;
    }

    if (coin === undefined || coin === null || isNaN(Number(coin)) || Number(coin) < 0) {
      res.status(400).json({ success: false, message: 'Valid Coin amount is required (>= 0)' });
      return;
    }

    const levelType = (type && String(type).toLowerCase() === 'charm') ? 'charm' : 'wealth';

    const newLevel = new Level({
      name: name.trim(),
      coin: Number(coin),
      image: image ? image.trim() : '',
      accessibleFunction: accessibleFunction ? accessibleFunction.trim() : '',
      order: order ? Number(order) : 0,
      status: status || 'active',
      type: levelType,
    });

    await newLevel.save();

    res.status(201).json({
      success: true,
      message: 'Level created successfully',
      data: {
        ...newLevel.toObject(),
        id: newLevel._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating level:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

function scopedLevelFilter(id: string, type?: 'wealth' | 'charm') {
  if (type === 'wealth') return { _id: id, $or: [{ type }, { type: null }] };
  if (type === 'charm') return { _id: id, type };
  return { _id: id };
}

export const updateLevel = async (req: Request, res: Response, scope?: 'wealth' | 'charm'): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      name,
      coin,
      image,
      accessibleFunction,
      order,
      status,
      type,
    } = req.body;

    const filter = scopedLevelFilter(id, scope);
    const level = await Level.findOne(filter);
    if (!level) {
      res.status(404).json({ success: false, message: 'Level not found' });
      return;
    }

    if (name !== undefined) level.name = name.trim();
    if (coin !== undefined) level.coin = Number(coin);
    if (image !== undefined) level.image = image.trim();
    if (accessibleFunction !== undefined) level.accessibleFunction = accessibleFunction.trim();
    if (order !== undefined) level.order = Number(order);
    if (status !== undefined) level.status = status;
    if (!scope && type !== undefined && ['wealth', 'charm'].includes(String(type).toLowerCase())) {
      level.type = String(type).toLowerCase() as 'wealth' | 'charm';
    }

    if (scope) {
      const updated = await Level.findOneAndUpdate(filter, { $set: {
        name: level.name,
        coin: level.coin,
        image: level.image,
        accessibleFunction: level.accessibleFunction,
        order: level.order,
        status: level.status,
      } }, { runValidators: true });
      if (!updated) {
        res.status(404).json({ success: false, message: 'Level not found' });
        return;
      }
    } else {
      await level.save();
    }

    res.status(200).json({
      success: true,
      message: 'Level updated successfully',
      data: {
        ...level.toObject(),
        id: level._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating level:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteLevel = async (req: Request, res: Response, scope?: 'wealth' | 'charm'): Promise<void> => {
  try {
    const { id } = req.params;
    const level = await Level.findOneAndDelete(scopedLevelFilter(id, scope));

    if (!level) {
      res.status(404).json({ success: false, message: 'Level not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Level deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting level:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const clearAllLevels = async (_req: Request, res: Response): Promise<void> => {
  try {
    await Level.deleteMany({});
    res.status(200).json({
      success: true,
      message: 'All levels removed successfully',
    });
  } catch (error: any) {
    console.error('Error clearing levels:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};
