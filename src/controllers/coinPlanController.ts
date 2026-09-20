import { Request, Response } from 'express';
import { CoinPlan, UserTypeTarget } from '../models/CoinPlan';

const DEFAULT_PLANS = [
  {
    name: 'Starter Pack',
    userType: 'user' as UserTypeTarget,
    price: 0.99,
    coins: 100,
    bonus: 10,
    currency: 'USD',
    status: 'active',
    badge: 'Popular',
    description: 'Perfect for beginners and new live stream viewers.',
    order: 1,
  },
  {
    name: 'Standard Pack',
    userType: 'user' as UserTypeTarget,
    price: 4.99,
    coins: 500,
    bonus: 75,
    currency: 'USD',
    status: 'active',
    badge: 'Best Value',
    description: 'Get extra bonus coins for regular gifting.',
    order: 2,
  },
  {
    name: 'Host Boost Pack',
    userType: 'host' as UserTypeTarget,
    price: 19.99,
    coins: 2200,
    bonus: 400,
    currency: 'USD',
    status: 'active',
    badge: 'Host Special',
    description: 'Designed for broadcasters and active room hosts.',
    order: 3,
  },
  {
    name: 'Agency Master Bundle',
    userType: 'agency' as UserTypeTarget,
    price: 99.99,
    coins: 12000,
    bonus: 3000,
    currency: 'USD',
    status: 'active',
    badge: 'Agency Pro',
    description: 'Bulk coin allocation pack for agency managers.',
    order: 4,
  },
  {
    name: 'Coin Seller Merchant Pack',
    userType: 'coin_seller' as UserTypeTarget,
    price: 249.99,
    coins: 35000,
    bonus: 10000,
    currency: 'USD',
    status: 'active',
    badge: 'Merchant VIP',
    description: 'Highest discount reseller package for verified coin sellers.',
    order: 5,
  },
  {
    name: 'BD Growth Package',
    userType: 'bd' as UserTypeTarget,
    price: 49.99,
    coins: 6000,
    bonus: 1200,
    currency: 'USD',
    status: 'active',
    badge: 'BD Special',
    description: 'Empower Business Developers to support teams.',
    order: 6,
  },
  {
    name: 'BDM Executive Pack',
    userType: 'bdm' as UserTypeTarget,
    price: 149.99,
    coins: 20000,
    bonus: 5000,
    currency: 'USD',
    status: 'active',
    badge: 'Executive',
    description: 'Dedicated bundle for Business Development Managers.',
    order: 7,
  },
];

export const getAllPlans = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userType, status, currency, search, sort = 'price_asc' } = req.query;

    const filter: any = {};

    if (userType && userType !== 'all') {
      filter.userType = userType;
    }

    if (status && status !== 'all') {
      filter.status = status;
    }

    if (currency && currency !== 'all') {
      filter.currency = (currency as string).toUpperCase();
    }

    if (search) {
      filter.name = { $regex: search as string, $options: 'i' };
    }

    let sortOption: any = { order: 1, price: 1 };
    if (sort === 'price_desc') sortOption = { price: -1 };
    if (sort === 'coins_desc') sortOption = { coins: -1 };
    if (sort === 'newest') sortOption = { createdAt: -1 };

    let plans = await CoinPlan.find(filter).sort(sortOption);

    // Auto-seed if database has 0 records and no query filters applied
    if (plans.length === 0 && Object.keys(filter).length === 0) {
      const count = await CoinPlan.countDocuments();
      if (count === 0) {
        await CoinPlan.insertMany(DEFAULT_PLANS);
        plans = await CoinPlan.find().sort(sortOption);
      }
    }

    res.json({
      success: true,
      total: plans.length,
      data: plans,
    });
  } catch (error: any) {
    console.error('Error fetching coin plans:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch coin plans',
      error: error.message,
    });
  }
};

export const getPlanById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const plan = await CoinPlan.findById(id);

    if (!plan) {
      res.status(404).json({
        success: false,
        message: 'Plan not found',
      });
      return;
    }

    res.json({
      success: true,
      data: plan,
    });
  } catch (error: any) {
    console.error('Error fetching plan:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch plan',
      error: error.message,
    });
  }
};

export const createPlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      name,
      userType = 'all',
      price,
      coins,
      bonus = 0,
      currency = 'USD',
      status = 'active',
      badge = '',
      description = '',
      order = 0,
      icon = '',
      features = [],
    } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Package name is required' });
      return;
    }

    if (price === undefined || price === null || Number(price) < 0) {
      res.status(400).json({ success: false, message: 'Valid price is required (>= 0)' });
      return;
    }

    if (!coins || Number(coins) < 1) {
      res.status(400).json({ success: false, message: 'Valid coins count is required (>= 1)' });
      return;
    }

    const validUserTypes: UserTypeTarget[] = ['all', 'user', 'bdm', 'bd', 'host', 'agency', 'coin_seller'];
    const sanitizedUserType = validUserTypes.includes(userType) ? userType : 'all';

    const newPlan = new CoinPlan({
      name: name.trim(),
      userType: sanitizedUserType,
      price: Number(price),
      coins: Number(coins),
      bonus: Number(bonus) || 0,
      currency: (currency || 'USD').trim().toUpperCase(),
      status: status === 'inactive' ? 'inactive' : 'active',
      badge: badge?.trim() || '',
      description: description?.trim() || '',
      order: Number(order) || 0,
      icon: icon?.trim() || '',
      features: Array.isArray(features) ? features : [],
    });

    await newPlan.save();

    res.status(201).json({
      success: true,
      message: 'Package plan created successfully',
      data: newPlan,
    });
  } catch (error: any) {
    console.error('Error creating plan:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create plan',
      error: error.message,
    });
  }
};

export const updatePlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      name,
      userType,
      price,
      coins,
      bonus,
      currency,
      status,
      badge,
      description,
      order,
      icon,
      features,
    } = req.body;

    const plan = await CoinPlan.findById(id);
    if (!plan) {
      res.status(404).json({ success: false, message: 'Plan not found' });
      return;
    }

    if (name !== undefined) plan.name = name.trim();
    if (userType !== undefined) {
      const validUserTypes: UserTypeTarget[] = ['all', 'user', 'bdm', 'bd', 'host', 'agency', 'coin_seller'];
      if (validUserTypes.includes(userType)) {
        plan.userType = userType;
      }
    }
    if (price !== undefined) plan.price = Math.max(0, Number(price));
    if (coins !== undefined) plan.coins = Math.max(1, Number(coins));
    if (bonus !== undefined) plan.bonus = Math.max(0, Number(bonus));
    if (currency !== undefined) plan.currency = currency.trim().toUpperCase();
    if (status !== undefined) plan.status = status === 'inactive' ? 'inactive' : 'active';
    if (badge !== undefined) plan.badge = badge.trim();
    if (description !== undefined) plan.description = description.trim();
    if (order !== undefined) plan.order = Number(order) || 0;
    if (icon !== undefined) plan.icon = icon.trim();
    if (features !== undefined && Array.isArray(features)) plan.features = features;

    await plan.save();

    res.json({
      success: true,
      message: 'Package plan updated successfully',
      data: plan,
    });
  } catch (error: any) {
    console.error('Error updating plan:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update plan',
      error: error.message,
    });
  }
};

export const deletePlan = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const plan = await CoinPlan.findByIdAndDelete(id);

    if (!plan) {
      res.status(404).json({ success: false, message: 'Plan not found' });
      return;
    }

    res.json({
      success: true,
      message: 'Package plan deleted successfully',
      data: { id },
    });
  } catch (error: any) {
    console.error('Error deleting plan:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete plan',
      error: error.message,
    });
  }
};

export const togglePlanStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const plan = await CoinPlan.findById(id);

    if (!plan) {
      res.status(404).json({ success: false, message: 'Plan not found' });
      return;
    }

    plan.status = plan.status === 'active' ? 'inactive' : 'active';
    await plan.save();

    res.json({
      success: true,
      message: `Plan marked as ${plan.status}`,
      data: plan,
    });
  } catch (error: any) {
    console.error('Error toggling plan status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update plan status',
      error: error.message,
    });
  }
};

export const getPlanStats = async (_req: Request, res: Response): Promise<void> => {
  try {
    const totalPlans = await CoinPlan.countDocuments();
    const activePlans = await CoinPlan.countDocuments({ status: 'active' });
    const inactivePlans = await CoinPlan.countDocuments({ status: 'inactive' });

    const userTypeAggregation = await CoinPlan.aggregate([
      {
        $group: {
          _id: '$userType',
          count: { $sum: 1 },
          totalCoins: { $sum: '$coins' },
        },
      },
    ]);

    const currencyAggregation = await CoinPlan.aggregate([
      {
        $group: {
          _id: '$currency',
          count: { $sum: 1 },
        },
      },
    ]);

    res.json({
      success: true,
      data: {
        totalPlans,
        activePlans,
        inactivePlans,
        byUserType: userTypeAggregation,
        byCurrency: currencyAggregation,
      },
    });
  } catch (error: any) {
    console.error('Error getting plan statistics:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to get statistics',
      error: error.message,
    });
  }
};

