import { Request, Response } from 'express';
import { Event } from '../models/Event';

/* ==========================================================================
   Event Controllers
   ========================================================================== */

export const getEvents = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, category, search, featured } = req.query;
    const query: Record<string, any> = {};

    if (status && status !== 'all') {
      query.status = status;
    }
    if (category && category !== 'all') {
      query.category = category;
    }
    if (featured !== undefined) {
      query.isFeatured = featured === 'true';
    }
    if (search) {
      const searchRegex = new RegExp(String(search).trim(), 'i');
      query.$or = [
        { title: searchRegex },
        { subtitle: searchRegex },
        { description: searchRegex },
        { prizePool: searchRegex },
      ];
    }

    let events = await Event.find(query).sort({ isFeatured: -1, order: 1, createdAt: -1 });

    // Auto-seed standard events if empty
    if (events.length === 0 && (!status || status === 'all' || status === 'active') && (!category || category === 'all') && !search) {
      const now = new Date();
      const in7Days = new Date();
      in7Days.setDate(now.getDate() + 7);
      const in14Days = new Date();
      in14Days.setDate(now.getDate() + 14);
      const in30Days = new Date();
      in30Days.setDate(now.getDate() + 30);

      const defaultEvents = [
        {
          title: 'WinLive Autumn Grand Gala 2026',
          subtitle: 'Global Streamer & Gifter Championship',
          description: 'The biggest festival of the season! Join live streams, send exclusive festival gifts, and climb the champions leaderboard.',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848493/winlive/general/nrl0isc9ec9ic7o5mz9q.png',
          category: 'festival',
          startDate: now,
          endDate: in14Days,
          prizePool: '5,000,000 Coins & Diamonds',
          rules: '1. All streamers and users are eligible to participate.\n2. Earn 10 Glory Points for every 100 Coins gifted or received.\n3. Top 3 Winners receive exclusive Golden Winged mount, custom VIP Badge, and real cash rewards.',
          status: 'active',
          order: 1,
          actionType: 'room',
          actionValue: '',
          participantsCount: 1420,
          isFeatured: true,
        },
        {
          title: 'Supreme PK Super Battle Arena',
          subtitle: 'Live Stream 1v1 PK Tournament',
          description: 'Battle head-to-head with top streamers! Challenge rivals, rack up consecutive win streaks, and earn tournament glory.',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848485/winlive/general/iv8w4vuyftxmomj5qwmq.png',
          category: 'pk',
          startDate: now,
          endDate: in7Days,
          prizePool: '2,500,000 Coins',
          rules: '1. Win 1v1 PK battles to earn Arena Points.\n2. Streaks multiplier: 3x streak gives 20% bonus points.\n3. PK MVP streamer receives 3D Custom Entry Effect and Hall of Fame title.',
          status: 'active',
          order: 2,
          actionType: 'room',
          actionValue: '',
          participantsCount: 890,
          isFeatured: true,
        },
        {
          title: 'Star Singer Voice Contest',
          subtitle: 'Multi-Guest Audio Room Singing Battle',
          description: 'Showcase your vocal talents! Compete in 8-seat audio rooms, get voted by celebrity judges, and sign with official partner agencies.',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848454/winlive/general/ekh2b1f1cuij51uf3a6w.png',
          category: 'tournament',
          startDate: now,
          endDate: in30Days,
          prizePool: '1,500,000 Coins',
          rules: '1. Sing live in featured audition audio rooms.\n2. Audience sends Music Rose gifts to vote.\n3. Top 5 vocalists receive Agency Sponsorship and Verification Badge.',
          status: 'active',
          order: 3,
          actionType: 'room',
          actionValue: '',
          participantsCount: 650,
          isFeatured: false,
        },
        {
          title: 'Daily Lucky Gifting Carnival',
          subtitle: 'Daily Gifting Rewards & Bonus Coins',
          description: 'Send daily lucky gifts in any live broadcast room and unlock randomized jackpot rewards and EXP multipliers!',
          image: 'https://res.cloudinary.com/kg5zedhc/image/upload/v1789848526/winlive/general/rz5egl7cnmubppy4ednp.png',
          category: 'daily',
          startDate: now,
          endDate: in30Days,
          prizePool: '500,000 Coins Daily',
          rules: '1. Send Lucky Gift box in live rooms.\n2. Win up to 500x coin returns instantly.\n3. Daily leaderboard resets at 00:00 UTC.',
          status: 'active',
          order: 4,
          actionType: 'recharge',
          actionValue: '',
          participantsCount: 3200,
          isFeatured: false,
        },
      ];

      await Event.insertMany(defaultEvents);
      events = await Event.find(query).sort({ isFeatured: -1, order: 1, createdAt: -1 });
    }

    const formatted = events.map((e) => ({
      ...e.toObject(),
      id: e._id.toString(),
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (error: any) {
    console.error('Error fetching events:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getEventById = async (req: Request, res: Response): Promise<void> => {
  try {
    const event = await Event.findById(req.params.id);
    if (!event) {
      res.status(404).json({ success: false, message: 'Event not found' });
      return;
    }
    res.status(200).json({
      success: true,
      data: {
        ...event.toObject(),
        id: event._id.toString(),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createEvent = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      title,
      subtitle,
      description,
      image,
      category,
      startDate,
      endDate,
      prizePool,
      rules,
      status,
      order,
      actionType,
      actionValue,
      isFeatured,
    } = req.body;

    if (!title || title.trim() === '') {
      res.status(400).json({ success: false, message: 'Event Title is required' });
      return;
    }

    if (!image || image.trim() === '') {
      res.status(400).json({ success: false, message: 'Event Image/Banner is required' });
      return;
    }

    if (!endDate) {
      res.status(400).json({ success: false, message: 'Event End Date is required' });
      return;
    }

    const newEvent = new Event({
      title: title.trim(),
      subtitle: subtitle ? subtitle.trim() : '',
      description: description ? description.trim() : '',
      image: image.trim(),
      category: category || 'festival',
      startDate: startDate ? new Date(startDate) : new Date(),
      endDate: new Date(endDate),
      prizePool: prizePool ? prizePool.trim() : '1,000,000 Coins',
      rules: rules ? rules.trim() : '',
      status: status || 'active',
      order: order ? Number(order) : 0,
      actionType: actionType || 'none',
      actionValue: actionValue ? actionValue.trim() : '',
      isFeatured: Boolean(isFeatured),
      participantsCount: 0,
    });

    await newEvent.save();

    res.status(201).json({
      success: true,
      message: 'Event created successfully',
      data: {
        ...newEvent.toObject(),
        id: newEvent._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error creating event:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateEvent = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      title,
      subtitle,
      description,
      image,
      category,
      startDate,
      endDate,
      prizePool,
      rules,
      status,
      order,
      actionType,
      actionValue,
      isFeatured,
      participantsCount,
    } = req.body;

    const event = await Event.findById(id);
    if (!event) {
      res.status(404).json({ success: false, message: 'Event not found' });
      return;
    }

    if (title !== undefined) event.title = title.trim();
    if (subtitle !== undefined) event.subtitle = subtitle.trim();
    if (description !== undefined) event.description = description.trim();
    if (image !== undefined) event.image = image.trim();
    if (category !== undefined) event.category = category;
    if (startDate !== undefined) event.startDate = new Date(startDate);
    if (endDate !== undefined) event.endDate = new Date(endDate);
    if (prizePool !== undefined) event.prizePool = prizePool.trim();
    if (rules !== undefined) event.rules = rules.trim();
    if (status !== undefined) event.status = status;
    if (order !== undefined) event.order = Number(order);
    if (actionType !== undefined) event.actionType = actionType;
    if (actionValue !== undefined) event.actionValue = actionValue.trim();
    if (isFeatured !== undefined) event.isFeatured = Boolean(isFeatured);
    if (participantsCount !== undefined) event.participantsCount = Number(participantsCount);

    await event.save();

    res.status(200).json({
      success: true,
      message: 'Event updated successfully',
      data: {
        ...event.toObject(),
        id: event._id.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error updating event:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteEvent = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const event = await Event.findByIdAndDelete(id);

    if (!event) {
      res.status(404).json({ success: false, message: 'Event not found' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'Event deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting event:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleEventStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const event = await Event.findById(id);

    if (!event) {
      res.status(404).json({ success: false, message: 'Event not found' });
      return;
    }

    event.status = event.status === 'active' ? 'inactive' : 'active';
    await event.save();

    res.status(200).json({
      success: true,
      message: `Event status changed to ${event.status}`,
      data: {
        id: event._id.toString(),
        status: event.status,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const joinEvent = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const event = await Event.findById(id);

    if (!event) {
      res.status(404).json({ success: false, message: 'Event not found' });
      return;
    }

    event.participantsCount = (event.participantsCount || 0) + 1;
    await event.save();

    res.status(200).json({
      success: true,
      message: 'Successfully registered for event! 🎉',
      data: {
        id: event._id.toString(),
        participantsCount: event.participantsCount,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

