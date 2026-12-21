import { Request, Response } from 'express';
import { Setting } from '../models/Setting';
import { Currency } from '../models/Currency';

async function getEconomyCurrency() {
  const defaults = await Currency.find({ isDefault: true, status: 'active' }).select('currencyCode symbol').lean();
  return defaults.length === 1
    ? { economyCurrency: defaults[0].currencyCode, economyCurrencySymbol: defaults[0].symbol }
    : { economyCurrency: null, economyCurrencySymbol: null };
}

/**
 * Get or initialize global system settings
 */
const getOrCreateSettings = async () => {
  let setting = await Setting.findOne();
  if (!setting) {
    setting = await Setting.create({
      coinBaseAmount: 10,
      coinBaseCoins: 1000,
      coinDefaultPrice: 0.01,
      minCoinBuyAmount: 1.0,
      minCoinBuyCoins: 100,

      beanBaseAmount: 10,
      beanBaseBeans: 10000,
      beanDefaultPrice: 0.001,
      minBeanWithdrawAmount: 5.0,
      minBeanWithdrawBeans: 5000,

      beanConvertBaseBeans: 100,
      beanConvertBaseCoins: 100,
      beanToCoinRate: 1.0,
      minBeanToCoinConvert: 100,
      giftConvertBaseCoins: 100,
      giftConvertBaseBeans: 60,
      giftCoinToBeanRate: 0.6,
      appName: 'WinLive',
      supportEmail: 'support@winlive.com',
      contactPhone: '+880 1800-WINLIVE',
      appVersion: '1.0.4',
      minAppVersion: '1.0.0',
      maintenanceMode: false,
    });
  }
  return setting;
};

/**
 * GET /api/settings
 * Get all system settings
 */
export const getSettings = async (_req: Request, res: Response): Promise<void> => {
  try {
    const settings = await getOrCreateSettings();
    res.json({
      success: true,
      data: { ...settings.toObject(), ...await getEconomyCurrency() },
    });
  } catch (error: any) {
    console.error('Error fetching settings:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch settings', error: error.message });
  }
};

/**
 * GET /api/settings/economy
 * Public endpoint to fetch coin/bean economy rates for mobile apps and web
 */
export const getEconomySettings = async (_req: Request, res: Response): Promise<void> => {
  try {
    const settings = await getOrCreateSettings();
    res.json({
      success: true,
      data: {
        ...await getEconomyCurrency(),
        // Coin
        coinBaseAmount: settings.coinBaseAmount ?? 10,
        coinBaseCoins: settings.coinBaseCoins ?? 1000,
        coinDefaultPrice: settings.coinDefaultPrice ?? 0.01,
        minCoinBuyAmount: settings.minCoinBuyAmount ?? 1.0,
        minCoinBuyCoins: settings.minCoinBuyCoins ?? 100,

        // Bean
        beanBaseAmount: settings.beanBaseAmount ?? 10,
        beanBaseBeans: settings.beanBaseBeans ?? 10000,
        beanDefaultPrice: settings.beanDefaultPrice ?? 0.001,
        minBeanWithdrawAmount: settings.minBeanWithdrawAmount ?? 5.0,
        minBeanWithdrawBeans: settings.minBeanWithdrawBeans ?? 5000,

        // Conversion
        beanConvertBaseBeans: settings.beanConvertBaseBeans ?? 100,
        beanConvertBaseCoins: settings.beanConvertBaseCoins ?? 100,
        beanToCoinRate: settings.beanToCoinRate ?? 1.0,
        minBeanToCoinConvert: settings.minBeanToCoinConvert ?? 100,
        giftConvertBaseCoins: settings.giftConvertBaseCoins ?? 100,
        giftConvertBaseBeans: settings.giftConvertBaseBeans ?? 60,
        giftCoinToBeanRate: settings.giftCoinToBeanRate ?? 0.6,
        luckyPocketMinCoins: settings.luckyPocketMinCoins ?? 5000,
        luckyPocketMinPeople: settings.luckyPocketMinPeople ?? 1,

        // General
        appName: settings.appName,
        appVersion: settings.appVersion,
        supportEmail: settings.supportEmail,
        contactPhone: settings.contactPhone,
        maintenanceMode: settings.maintenanceMode,
        pkBattleDefaultDurationSeconds: settings.pkBattleDefaultDurationSeconds ?? 180,
        pkBattleDurationsSeconds:
          Array.isArray(settings.pkBattleDurationsSeconds) && settings.pkBattleDurationsSeconds.length > 0
            ? settings.pkBattleDurationsSeconds
            : [180, 300, 600],
      },
    });
  } catch (error: any) {
    console.error('Error fetching economy settings:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch economy settings', error: error.message });
  }
};

/**
 * PUT /api/settings
 * Update system settings (Admin)
 */
export const updateSettings = async (req: Request, res: Response): Promise<void> => {
  try {
    const updates = req.body;
    if (updates.economyCurrency !== undefined) {
      const current = await getEconomyCurrency();
      if (!current.economyCurrency || updates.economyCurrency !== current.economyCurrency) {
        res.status(409).json({ success: false, message: 'Default currency changed or is unavailable. Reload settings before saving.' });
        return;
      }
    }
    for (const [field, max] of [
      ['luckyPocketMinCoins', 999999999],
      ['luckyPocketMinPeople', 50],
    ] as const) {
      if (updates[field] === undefined) continue;
      const value = updates[field];
      if (!Number.isSafeInteger(value) || value < 1 || value > max) {
        res.status(400).json({
          success: false,
          message: field === 'luckyPocketMinCoins'
            ? 'Minimum Lucky Pocket coins must be a whole number from 1 to 999,999,999'
            : 'Minimum Lucky Pocket people must be a whole number from 1 to 50',
        });
        return;
      }
    }
    let setting = await getOrCreateSettings();
    if (updates.luckyPocketMinCoins !== undefined) setting.luckyPocketMinCoins = updates.luckyPocketMinCoins;
    if (updates.luckyPocketMinPeople !== undefined) setting.luckyPocketMinPeople = updates.luckyPocketMinPeople;

    // 1. Process Coin pricing calculation
    if (updates.coinBaseAmount !== undefined || updates.coinBaseCoins !== undefined) {
      const baseAmount = Number(updates.coinBaseAmount ?? setting.coinBaseAmount) || 10;
      const baseCoins = Number(updates.coinBaseCoins ?? setting.coinBaseCoins) || 1000;
      setting.coinBaseAmount = baseAmount;
      setting.coinBaseCoins = baseCoins;
      // Auto-calculated unit price
      setting.coinDefaultPrice = Number((baseAmount / baseCoins).toFixed(6));
    } else if (updates.coinDefaultPrice !== undefined) {
      setting.coinDefaultPrice = Number(updates.coinDefaultPrice) || 0.01;
    }

    // Process Minimum Coin Buy limit
    if (updates.minCoinBuyAmount !== undefined) {
      const minAmount = Number(updates.minCoinBuyAmount) || 1.0;
      setting.minCoinBuyAmount = minAmount;
      setting.minCoinBuyCoins = Math.ceil(minAmount / (setting.coinDefaultPrice || 0.01));
    } else if (updates.minCoinBuyCoins !== undefined) {
      const minCoins = Number(updates.minCoinBuyCoins) || 100;
      setting.minCoinBuyCoins = minCoins;
      setting.minCoinBuyAmount = Number((minCoins * (setting.coinDefaultPrice || 0.01)).toFixed(2));
    }

    // 2. Process Bean pricing calculation
    if (updates.beanBaseAmount !== undefined || updates.beanBaseBeans !== undefined) {
      const baseAmount = Number(updates.beanBaseAmount ?? setting.beanBaseAmount) || 10;
      const baseBeans = Number(updates.beanBaseBeans ?? setting.beanBaseBeans) || 10000;
      setting.beanBaseAmount = baseAmount;
      setting.beanBaseBeans = baseBeans;
      // Auto-calculated unit price
      setting.beanDefaultPrice = Number((baseAmount / baseBeans).toFixed(6));
    } else if (updates.beanDefaultPrice !== undefined) {
      setting.beanDefaultPrice = Number(updates.beanDefaultPrice) || 0.001;
    }

    // Process Minimum Bean Withdraw limit
    if (updates.minBeanWithdrawAmount !== undefined) {
      const minAmount = Number(updates.minBeanWithdrawAmount) || 5.0;
      setting.minBeanWithdrawAmount = minAmount;
      setting.minBeanWithdrawBeans = Math.ceil(minAmount / (setting.beanDefaultPrice || 0.001));
    } else if (updates.minBeanWithdrawBeans !== undefined) {
      const minBeans = Number(updates.minBeanWithdrawBeans) || 5000;
      setting.minBeanWithdrawBeans = minBeans;
      setting.minBeanWithdrawAmount = Number((minBeans * (setting.beanDefaultPrice || 0.001)).toFixed(2));
    }

    // 3. Process Bean to Coin conversion settings
    if (updates.beanConvertBaseBeans !== undefined || updates.beanConvertBaseCoins !== undefined) {
      const baseBeans = Number(updates.beanConvertBaseBeans ?? setting.beanConvertBaseBeans) || 100;
      const baseCoins = Number(updates.beanConvertBaseCoins ?? setting.beanConvertBaseCoins) || 100;
      setting.beanConvertBaseBeans = baseBeans;
      setting.beanConvertBaseCoins = baseCoins;
      // Auto-calculated ratio: 1 Bean = (baseCoins / baseBeans) Coins
      setting.beanToCoinRate = Number((baseCoins / baseBeans).toFixed(6));
    } else if (updates.beanToCoinRate !== undefined) {
      setting.beanToCoinRate = Number(updates.beanToCoinRate) || 1.0;
    }
    if (updates.minBeanToCoinConvert !== undefined) {
      setting.minBeanToCoinConvert = Number(updates.minBeanToCoinConvert) || 100;
    }

    // Live gift settlement: the amount every recipient earns from a gift.
    if (updates.giftConvertBaseCoins !== undefined || updates.giftConvertBaseBeans !== undefined) {
      const baseCoins = Number(updates.giftConvertBaseCoins ?? setting.giftConvertBaseCoins) || 100;
      const baseBeans = Number(updates.giftConvertBaseBeans ?? setting.giftConvertBaseBeans) || 60;
      setting.giftConvertBaseCoins = baseCoins;
      setting.giftConvertBaseBeans = baseBeans;
      setting.giftCoinToBeanRate = Number((baseBeans / baseCoins).toFixed(6));
    } else if (updates.giftCoinToBeanRate !== undefined) {
      setting.giftCoinToBeanRate = Math.max(0.000001, Number(updates.giftCoinToBeanRate) || 0.6);
    }

    // 4. Other whitelisted fields
    const otherFields = [
      'appName',
      'supportEmail',
      'contactPhone',
      'aboutText',
      'appVersion',
      'minAppVersion',
      'maintenanceMode',
      'twoFactorAuth',
      'sessionTimeoutHours',
    ];

    otherFields.forEach((field) => {
      if (updates[field] !== undefined) {
        (setting as any)[field] = updates[field];
      }
    });

    if (updates.pkBattleDefaultDurationSeconds !== undefined) {
      const defSec = Math.min(3600, Math.max(30, Math.round(Number(updates.pkBattleDefaultDurationSeconds) || 180)));
      setting.pkBattleDefaultDurationSeconds = defSec;
    }

    if (Array.isArray(updates.pkBattleDurationsSeconds)) {
      const cleaned: number[] = updates.pkBattleDurationsSeconds
        .map((n: any) => Math.round(Number(n)))
        .filter((n: number) => Number.isFinite(n) && n >= 30 && n <= 3600);
      if (cleaned.length > 0) {
        setting.pkBattleDurationsSeconds = Array.from(new Set<number>(cleaned)).sort((a: number, b: number) => a - b);
      }
    }

    await setting.save();

    res.json({
      success: true,
      message: 'Settings updated successfully',
      data: setting,
    });
  } catch (error: any) {
    console.error('Error updating settings:', error);
    res.status(500).json({ success: false, message: 'Failed to update settings', error: error.message });
  }
};
