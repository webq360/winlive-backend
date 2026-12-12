import { Request, Response } from 'express';
import { Country } from '../models/Country';

export const DEFAULT_COUNTRIES = [
  { name: 'Bangladesh', flag: '🇧🇩', code: '+880', isoCode: 'BD', isDefault: true, isActive: true, sortOrder: 1 },
  { name: 'Saudi Arabia', flag: '🇸🇦', code: '+966', isoCode: 'SA', isDefault: false, isActive: true, sortOrder: 2 },
  { name: 'United Arab Emirates', flag: '🇦🇪', code: '+971', isoCode: 'AE', isDefault: false, isActive: true, sortOrder: 3 },
  { name: 'Qatar', flag: '🇶🇦', code: '+974', isoCode: 'QA', isDefault: false, isActive: true, sortOrder: 4 },
  { name: 'Kuwait', flag: '🇰🇼', code: '+965', isoCode: 'KW', isDefault: false, isActive: true, sortOrder: 5 },
  { name: 'Oman', flag: '🇴🇲', code: '+968', isoCode: 'OM', isDefault: false, isActive: true, sortOrder: 6 },
  { name: 'Bahrain', flag: '🇧🇭', code: '+973', isoCode: 'BH', isDefault: false, isActive: true, sortOrder: 7 },
  { name: 'India', flag: '🇮🇳', code: '+91', isoCode: 'IN', isDefault: false, isActive: true, sortOrder: 8 },
  { name: 'Pakistan', flag: '🇵🇰', code: '+92', isoCode: 'PK', isDefault: false, isActive: true, sortOrder: 9 },
  { name: 'Malaysia', flag: '🇲🇾', code: '+60', isoCode: 'MY', isDefault: false, isActive: true, sortOrder: 10 },
  { name: 'Singapore', flag: '🇸🇬', code: '+65', isoCode: 'SG', isDefault: false, isActive: true, sortOrder: 11 },
  { name: 'Philippines', flag: '🇵🇭', code: '+63', isoCode: 'PH', isDefault: false, isActive: true, sortOrder: 12 },
  { name: 'Indonesia', flag: '🇮🇩', code: '+62', isoCode: 'ID', isDefault: false, isActive: true, sortOrder: 13 },
  { name: 'Nepal', flag: '🇳🇵', code: '+977', isoCode: 'NP', isDefault: false, isActive: true, sortOrder: 14 },
  { name: 'Sri Lanka', flag: '🇱🇰', code: '+94', isoCode: 'LK', isDefault: false, isActive: true, sortOrder: 15 },
  { name: 'United States', flag: '🇺🇸', code: '+1', isoCode: 'US', isDefault: false, isActive: true, sortOrder: 16 },
  { name: 'United Kingdom', flag: '🇬🇧', code: '+44', isoCode: 'GB', isDefault: false, isActive: true, sortOrder: 17 },
  { name: 'Canada', flag: '🇨🇦', code: '+1', isoCode: 'CA', isDefault: false, isActive: true, sortOrder: 18 },
  { name: 'Australia', flag: '🇦🇺', code: '+61', isoCode: 'AU', isDefault: false, isActive: true, sortOrder: 19 },
  { name: 'Germany', flag: '🇩🇪', code: '+49', isoCode: 'DE', isDefault: false, isActive: true, sortOrder: 20 },
  { name: 'France', flag: '🇫🇷', code: '+33', isoCode: 'FR', isDefault: false, isActive: true, sortOrder: 21 },
  { name: 'Italy', flag: '🇮🇹', code: '+39', isoCode: 'IT', isDefault: false, isActive: true, sortOrder: 22 },
  { name: 'Spain', flag: '🇪🇸', code: '+34', isoCode: 'ES', isDefault: false, isActive: true, sortOrder: 23 },
  { name: 'Turkey', flag: '🇹🇷', code: '+90', isoCode: 'TR', isDefault: false, isActive: true, sortOrder: 24 },
  { name: 'Egypt', flag: '🇪🇬', code: '+20', isoCode: 'EG', isDefault: false, isActive: true, sortOrder: 25 },
  { name: 'Nigeria', flag: '🇳🇬', code: '+234', isoCode: 'NG', isDefault: false, isActive: true, sortOrder: 26 },
  { name: 'South Africa', flag: '🇿🇦', code: '+27', isoCode: 'ZA', isDefault: false, isActive: true, sortOrder: 27 },
  { name: 'Japan', flag: '🇯🇵', code: '+81', isoCode: 'JP', isDefault: false, isActive: true, sortOrder: 28 },
  { name: 'South Korea', flag: '🇰🇷', code: '+82', isoCode: 'KR', isDefault: false, isActive: true, sortOrder: 29 },
  { name: 'China', flag: '🇨🇳', code: '+86', isoCode: 'CN', isDefault: false, isActive: true, sortOrder: 30 },
  { name: 'Brazil', flag: '🇧🇷', code: '+55', isoCode: 'BR', isDefault: false, isActive: true, sortOrder: 31 },
];

/**
 * Seed countries if none exist
 */
async function ensureDefaultCountries(): Promise<void> {
  const count = await Country.countDocuments();
  if (count === 0) {
    await Country.insertMany(DEFAULT_COUNTRIES);
  }
}

/**
 * GET /api/countries
 * Public endpoint for Mobile App: Returns active countries
 */
export const getActiveCountries = async (_req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultCountries();

    const countries = await Country.find({ isActive: true })
      .sort({ isDefault: -1, sortOrder: 1, name: 1 })
      .select('name flag code isoCode isDefault sortOrder');

    res.json({
      success: true,
      total: countries.length,
      data: countries,
    });
  } catch (error: any) {
    console.error('Error fetching active countries:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch countries',
      error: error.message,
    });
  }
};

/**
 * GET /api/admin/countries
 * Admin endpoint: Returns all countries (active & inactive) with filter/search
 */
export const getAllCountries = async (req: Request, res: Response): Promise<void> => {
  try {
    await ensureDefaultCountries();

    const { search, status } = req.query;
    const query: any = {};

    if (search && typeof search === 'string') {
      query.$or = [
        { name: { $regex: search.trim(), $options: 'i' } },
        { code: { $regex: search.trim(), $options: 'i' } },
        { isoCode: { $regex: search.trim(), $options: 'i' } },
      ];
    }

    if (status === 'active') {
      query.isActive = true;
    } else if (status === 'inactive') {
      query.isActive = false;
    }

    const countries = await Country.find(query).sort({ isDefault: -1, sortOrder: 1, name: 1 });

    const totalCount = await Country.countDocuments();
    const activeCount = await Country.countDocuments({ isActive: true });
    const inactiveCount = totalCount - activeCount;

    res.json({
      success: true,
      total: countries.length,
      stats: {
        total: totalCount,
        active: activeCount,
        inactive: inactiveCount,
      },
      data: countries,
    });
  } catch (error: any) {
    console.error('Error fetching all countries:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch countries',
      error: error.message,
    });
  }
};

/**
 * GET /api/admin/countries/:id
 */
export const getCountryById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const country = await Country.findById(id);

    if (!country) {
      res.status(404).json({ success: false, message: 'Country not found' });
      return;
    }

    res.json({ success: true, data: country });
  } catch (error: any) {
    console.error('Error fetching country:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch country',
      error: error.message,
    });
  }
};

/**
 * POST /api/admin/countries
 */
export const createCountry = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, flag, code, isoCode, isActive = true, isDefault = false, sortOrder = 0 } = req.body;

    if (!name || !name.trim()) {
      res.status(400).json({ success: false, message: 'Country name is required' });
      return;
    }
    if (!flag || !flag.trim()) {
      res.status(400).json({ success: false, message: 'Flag emoji is required' });
      return;
    }
    if (!code || !code.trim()) {
      res.status(400).json({ success: false, message: 'Dialing code is required' });
      return;
    }

    // Check duplicate name
    const existing = await Country.findOne({ name: { $regex: `^${name.trim()}$`, $options: 'i' } });
    if (existing) {
      res.status(400).json({ success: false, message: 'A country with this name already exists' });
      return;
    }

    // Ensure dialing code starts with '+'
    const cleanCode = code.trim().startsWith('+') ? code.trim() : `+${code.trim()}`;

    // If marked default, unset others
    if (isDefault) {
      await Country.updateMany({}, { isDefault: false });
    }

    const country = new Country({
      name: name.trim(),
      flag: flag.trim(),
      code: cleanCode,
      isoCode: isoCode ? isoCode.trim().toUpperCase() : undefined,
      isActive: Boolean(isActive),
      isDefault: Boolean(isDefault),
      sortOrder: Number(sortOrder) || 0,
    });

    await country.save();
    req.app.get('socketService')?.emitHomeFeedChanged('countries');

    res.status(201).json({
      success: true,
      message: 'Country created successfully',
      data: country,
    });
  } catch (error: any) {
    console.error('Error creating country:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create country',
      error: error.message,
    });
  }
};

/**
 * PUT /api/admin/countries/:id
 */
export const updateCountry = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, flag, code, isoCode, isActive, isDefault, sortOrder } = req.body;

    const country = await Country.findById(id);
    if (!country) {
      res.status(404).json({ success: false, message: 'Country not found' });
      return;
    }

    if (name && name.trim()) {
      // Check duplicate name on other records
      const duplicate = await Country.findOne({
        _id: { $ne: id },
        name: { $regex: `^${name.trim()}$`, $options: 'i' },
      });
      if (duplicate) {
        res.status(400).json({ success: false, message: 'Another country with this name already exists' });
        return;
      }
      country.name = name.trim();
    }

    if (flag && flag.trim()) {
      country.flag = flag.trim();
    }

    if (code && code.trim()) {
      country.code = code.trim().startsWith('+') ? code.trim() : `+${code.trim()}`;
    }

    if (isoCode !== undefined) {
      country.isoCode = isoCode ? isoCode.trim().toUpperCase() : undefined;
    }

    if (isActive !== undefined) {
      country.isActive = Boolean(isActive);
    }

    if (sortOrder !== undefined) {
      country.sortOrder = Number(sortOrder) || 0;
    }

    if (isDefault !== undefined && Boolean(isDefault)) {
      await Country.updateMany({ _id: { $ne: id } }, { isDefault: false });
      country.isDefault = true;
      country.isActive = true; // Default must be active
    } else if (isDefault !== undefined && !isDefault) {
      country.isDefault = false;
    }

    await country.save();
    req.app.get('socketService')?.emitHomeFeedChanged('countries');

    res.json({
      success: true,
      message: 'Country updated successfully',
      data: country,
    });
  } catch (error: any) {
    console.error('Error updating country:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update country',
      error: error.message,
    });
  }
};

/**
 * PATCH /api/admin/countries/:id/toggle-status
 */
export const toggleCountryStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const country = await Country.findById(id);

    if (!country) {
      res.status(404).json({ success: false, message: 'Country not found' });
      return;
    }

    if (country.isDefault && country.isActive) {
      res.status(400).json({
        success: false,
        message: 'Cannot disable the default country. Please set another country as default first.',
      });
      return;
    }

    country.isActive = !country.isActive;
    await country.save();
    req.app.get('socketService')?.emitHomeFeedChanged('countries');

    res.json({
      success: true,
      message: `Country ${country.isActive ? 'activated' : 'deactivated'} successfully`,
      data: country,
    });
  } catch (error: any) {
    console.error('Error toggling country status:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to toggle status',
      error: error.message,
    });
  }
};

/**
 * PATCH /api/admin/countries/:id/set-default
 */
export const setDefaultCountry = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const country = await Country.findById(id);

    if (!country) {
      res.status(404).json({ success: false, message: 'Country not found' });
      return;
    }

    await Country.updateMany({ _id: { $ne: id } }, { isDefault: false });
    country.isDefault = true;
    country.isActive = true;
    await country.save();
    req.app.get('socketService')?.emitHomeFeedChanged('countries');

    res.json({
      success: true,
      message: `${country.name} set as default country`,
      data: country,
    });
  } catch (error: any) {
    console.error('Error setting default country:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to set default country',
      error: error.message,
    });
  }
};

/**
 * DELETE /api/admin/countries/:id
 */
export const deleteCountry = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const country = await Country.findById(id);

    if (!country) {
      res.status(404).json({ success: false, message: 'Country not found' });
      return;
    }

    if (country.isDefault) {
      res.status(400).json({
        success: false,
        message: 'Cannot delete the default country. Please assign a new default country first.',
      });
      return;
    }

    await Country.findByIdAndDelete(id);
    req.app.get('socketService')?.emitHomeFeedChanged('countries');

    res.json({
      success: true,
      message: 'Country deleted successfully',
    });
  } catch (error: any) {
    console.error('Error deleting country:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete country',
      error: error.message,
    });
  }
};

