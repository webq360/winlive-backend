import { Request, Response } from 'express';
import { CoinPlan } from '../models/CoinPlan';
import { Currency } from '../models/Currency';

// Helper to compute metrics for a plan
const enrichPlan = (plan: any) => {
  const p = plan.toObject ? plan.toObject() : { ...plan };
  const base = Number(p.baseCoins ?? p.coins ?? 100);
  const sellerBuy = Number(p.coinSellerBuyingPrice ?? (p.price ? p.price * 0.8 : 0.8));
  const sellerSell = Number(p.coinSellerSellingPrice ?? p.userBuyingPrice ?? p.price ?? 1.0);
  const userBuy = Number(p.userBuyingPrice ?? p.coinSellerSellingPrice ?? p.price ?? 1.0);

  const sellerBonusPct = Number(p.coinSellerBonusPercentage ?? 0);
  const userBonusPct = Number(p.userBonusPercentage ?? 0);

  const sellerBonusCoins = Math.round(base * (sellerBonusPct / 100));
  const userBonusCoins = Math.round(base * (userBonusPct / 100));

  const sellerTotalCoins = base + sellerBonusCoins;
  const userTotalCoins = base + userBonusCoins;

  const profit = Math.max(0, sellerSell - sellerBuy);
  const marginPct = sellerBuy > 0 ? Number(((profit / sellerBuy) * 100).toFixed(1)) : 0;

  return {
    ...p,
    baseCoins: base,
    coinSellerBuyingPrice: sellerBuy,
    coinSellerSellingPrice: sellerSell,
    userBuyingPrice: userBuy,
    coinSellerBonusPercentage: sellerBonusPct,
    userBonusPercentage: userBonusPct,
    coinSellerBonusCoins: sellerBonusCoins,
    userBonusCoins: userBonusCoins,
    coinSellerTotalCoins: sellerTotalCoins,
    userTotalCoins: userTotalCoins,
    profit,
    marginPercentage: marginPct,
    userType: p.userType || 'all',
    // Legacy compatibility fields
    price: userBuy,
    coins: userTotalCoins,
    bonus: userBonusCoins,
  };
};

export const getAllPlans = async (req: Request, res: Response): Promise<void> => {
  try {
    const { status, currency, search, sort = 'price_asc', userType } = req.query;

    const filter: any = {};

    if (status && status !== 'all') {
      filter.status = status;
    }

    if (currency && currency !== 'all') {
      filter.currency = (currency as string).toUpperCase();
    }

    if (userType && userType !== 'all') {
      filter.userType = userType;
    }

    if (search) {
      filter.name = { $regex: search as string, $options: 'i' };
    }

    let sortOption: any = { order: 1, userBuyingPrice: 1, baseCoins: 1 };
    if (sort === 'price_desc') sortOption = { userBuyingPrice: -1 };
    if (sort === 'price_asc') sortOption = { userBuyingPrice: 1 };
    if (sort === 'coins_desc') sortOption = { baseCoins: -1 };
    if (sort === 'coins_asc') sortOption = { baseCoins: 1 };
    if (sort === 'newest') sortOption = { createdAt: -1 };

    let plans = await CoinPlan.find(filter).sort(sortOption);

    const enrichedPlans = plans.map(enrichPlan);

    res.json({
      success: true,
      total: enrichedPlans.length,
      data: enrichedPlans,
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
      data: enrichPlan(plan),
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
      baseCoins,
      coins, // optional fallback
      coinSellerBuyingPrice,
      coinSellerSellingPrice,
      userBuyingPrice,
      price, // optional fallback
      coinSellerBonusPercentage = 0,
      userBonusPercentage = 0,
      currency,
      status = 'active',
      badge = '',
      description = '',
      order = 0,
      icon = '',
      features = [],
      userType = 'all',
    } = req.body;

    if (!name || name.trim() === '') {
      res.status(400).json({ success: false, message: 'Package name is required' });
      return;
    }

    const finalBaseCoins = Number(baseCoins ?? coins);
    if (!finalBaseCoins || finalBaseCoins < 1) {
      res.status(400).json({ success: false, message: 'Base coins count is required (>= 1)' });
      return;
    }

    // Determine prices
    const parsedSellerBuy = Number(coinSellerBuyingPrice ?? (price ? Number(price) * 0.8 : 0));
    // Enforce rule: userBuyingPrice = coinSellerSellingPrice
    const parsedSellerSell = Number(coinSellerSellingPrice ?? userBuyingPrice ?? price ?? 0);
    const parsedUserBuy = parsedSellerSell; // Strictly equal

    if (parsedSellerBuy < 0) {
      res.status(400).json({ success: false, message: 'Coin seller buying price must be >= 0' });
      return;
    }

    if (parsedUserBuy < 0) {
      res.status(400).json({ success: false, message: 'User buying price must be >= 0' });
      return;
    }

    const newPlan = new CoinPlan({
      name: name.trim(),
      baseCoins: finalBaseCoins,
      coinSellerBuyingPrice: parsedSellerBuy,
      coinSellerSellingPrice: parsedSellerSell,
      userBuyingPrice: parsedUserBuy,
      coinSellerBonusPercentage: Math.max(0, Number(coinSellerBonusPercentage) || 0),
      userBonusPercentage: Math.max(0, Number(userBonusPercentage) || 0),
      currency: (currency || (await Currency.findOne({ isDefault: true }).select('currencyCode').lean())?.currencyCode || 'BDT').trim().toUpperCase(),
      status: status === 'inactive' ? 'inactive' : 'active',
      badge: badge?.trim() || '',
      description: description?.trim() || '',
      order: Number(order) || 0,
      icon: icon?.trim() || '',
      features: Array.isArray(features) ? features : [],
      // Legacy compatibility fields
      price: parsedUserBuy,
      coins: finalBaseCoins,
      bonus: Math.round(finalBaseCoins * (Number(userBonusPercentage || 0) / 100)),
      userType: userType || 'all',
    });

    await newPlan.save();

    res.status(201).json({
      success: true,
      message: 'Coin package created successfully',
      data: enrichPlan(newPlan),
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
      baseCoins,
      coins,
      coinSellerBuyingPrice,
      coinSellerSellingPrice,
      userBuyingPrice,
      price,
      coinSellerBonusPercentage,
      userBonusPercentage,
      currency,
      status,
      badge,
      description,
      order,
      icon,
      features,
      userType,
    } = req.body;

    const plan = await CoinPlan.findById(id);
    if (!plan) {
      res.status(404).json({ success: false, message: 'Plan not found' });
      return;
    }

    if (name !== undefined) plan.name = name.trim();

    const finalBaseCoins = baseCoins !== undefined ? Number(baseCoins) : coins !== undefined ? Number(coins) : undefined;
    if (finalBaseCoins !== undefined) {
      plan.baseCoins = Math.max(1, finalBaseCoins);
      plan.coins = plan.baseCoins;
    }

    if (coinSellerBuyingPrice !== undefined) {
      plan.coinSellerBuyingPrice = Math.max(0, Number(coinSellerBuyingPrice));
    }

    // Enforce rule: userBuyingPrice = coinSellerSellingPrice
    const updatedSelling = coinSellerSellingPrice !== undefined
      ? Number(coinSellerSellingPrice)
      : userBuyingPrice !== undefined
      ? Number(userBuyingPrice)
      : price !== undefined
      ? Number(price)
      : undefined;

    if (updatedSelling !== undefined) {
      plan.coinSellerSellingPrice = Math.max(0, updatedSelling);
      plan.userBuyingPrice = plan.coinSellerSellingPrice;
      plan.price = plan.coinSellerSellingPrice;
    }

    if (coinSellerBonusPercentage !== undefined) {
      plan.coinSellerBonusPercentage = Math.max(0, Number(coinSellerBonusPercentage));
    }

    if (userBonusPercentage !== undefined) {
      plan.userBonusPercentage = Math.max(0, Number(userBonusPercentage));
      plan.bonus = Math.round((plan.baseCoins ?? 100) * (plan.userBonusPercentage / 100));
    }

    if (currency !== undefined) plan.currency = currency.trim().toUpperCase();
    if (status !== undefined) plan.status = status === 'inactive' ? 'inactive' : 'active';
    if (badge !== undefined) plan.badge = badge.trim();
    if (description !== undefined) plan.description = description.trim();
    if (order !== undefined) plan.order = Number(order) || 0;
    if (icon !== undefined) plan.icon = icon.trim();
    if (features !== undefined && Array.isArray(features)) plan.features = features;
    if (userType !== undefined) plan.userType = userType || 'all';

    await plan.save();

    res.json({
      success: true,
      message: 'Coin package updated successfully',
      data: enrichPlan(plan),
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
      data: enrichPlan(plan),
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

    const plans = await CoinPlan.find();
    let totalBaseCoins = 0;
    let totalMargin = 0;
    let marginCount = 0;

    plans.forEach((p: any) => {
      const base = Number(p.baseCoins ?? p.coins ?? 0);
      totalBaseCoins += base;

      const buy = Number(p.coinSellerBuyingPrice ?? (p.price ? p.price * 0.8 : 0));
      const sell = Number(p.coinSellerSellingPrice ?? p.userBuyingPrice ?? p.price ?? 0);
      if (buy > 0 && sell >= buy) {
        totalMargin += ((sell - buy) / buy) * 100;
        marginCount++;
      }
    });

    const avgSellerMarginPercentage = marginCount > 0 ? Number((totalMargin / marginCount).toFixed(1)) : 0;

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
        totalBaseCoins,
        avgSellerMarginPercentage,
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
