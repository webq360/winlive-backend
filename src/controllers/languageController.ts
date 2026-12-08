import { Request, Response } from 'express';
import { Language } from '../models/Language';
import {
  DEFAULT_ENGLISH_TRANSLATIONS,
  INITIAL_SEED_LANGUAGES,
  MASTER_LANGUAGE_KEYS,
} from '../constants/languageKeys';

const toPlainTranslations = (raw: unknown): Record<string, string> => {
  const result: Record<string, string> = {};
  if (!raw) return result;
  if (raw instanceof Map) {
    raw.forEach((val, key) => {
      if (typeof key === 'string' && typeof val === 'string' && val.trim().length > 0) {
        result[key.trim()] = val.trim();
      }
    });
    return result;
  }
  if (typeof raw === 'object') {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof val === 'string' && val.trim().length > 0) {
        result[key.trim()] = val.trim();
      }
    }
  }
  return result;
};

const sanitizeTranslationsInput = (raw: unknown): Record<string, string> => {
  const clean: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return clean;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const trimmedKey = key.trim();
    if (!trimmedKey) continue;
    if (typeof val === 'string' && val.trim().length > 0) {
      clean[trimmedKey] = val.trim();
    }
  }
  return clean;
};

const serializeLanguage = (doc: any) => {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const translations = toPlainTranslations(obj.translations);
  return {
    _id: obj._id,
    name: obj.name,
    nativeName: obj.nativeName || '',
    code: obj.code,
    flag: obj.flag,
    isRtl: Boolean(obj.isRtl),
    isActive: Boolean(obj.isActive),
    isDefault: Boolean(obj.isDefault),
    sortOrder: typeof obj.sortOrder === 'number' ? obj.sortOrder : 0,
    translations,
    translatedCount: Object.keys(translations).length,
    totalKeys: MASTER_LANGUAGE_KEYS.length,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
};

let seedPromise: Promise<void> | null = null;
let syncedNewKeys = false;

async function ensureSeededLanguages() {
  const count = await Language.countDocuments();
  if (count === 0) {
    if (!seedPromise) {
      seedPromise = (async () => {
        try {
          const currentCount = await Language.countDocuments();
          if (currentCount === 0) {
            await Language.insertMany(INITIAL_SEED_LANGUAGES);
          }
        } finally {
          seedPromise = null;
        }
      })();
    }
    await seedPromise;
    syncedNewKeys = true;
    return;
  }

  if (!syncedNewKeys) {
    syncedNewKeys = true;
    for (const seed of INITIAL_SEED_LANGUAGES) {
      const existing = await Language.findOne({ code: seed.code });
      if (!existing) continue;
      const current = toPlainTranslations(existing.translations);
      let changed = false;
      for (const [k, v] of Object.entries(seed.translations)) {
        if (!current[k] && v.trim().length > 0) {
          current[k] = v;
          changed = true;
        }
      }
      if (changed) {
        existing.translations = current as any;
        await existing.save();
      }
    }
  }
}

// Public: Get active languages + default language + translations for Mobile App
export const getActiveLanguages = async (_req: Request, res: Response) => {
  try {
    await ensureSeededLanguages();

    const activeDocs = await Language.find({ isActive: true }).sort({
      isDefault: -1,
      sortOrder: 1,
      name: 1,
    });

    const languages = activeDocs.map(serializeLanguage);
    const defaultLang =
      languages.find((l) => l.isDefault) || languages[0] || null;

    const defaultTranslations: Record<string, string> = {
      ...DEFAULT_ENGLISH_TRANSLATIONS,
      ...(defaultLang?.translations || {}),
    };

    return res.status(200).json({
      success: true,
      data: {
        languages,
        defaultLanguage: defaultLang
          ? {
              name: defaultLang.name,
              code: defaultLang.code,
              flag: defaultLang.flag,
              isRtl: defaultLang.isRtl,
            }
          : { name: 'English', code: 'en', flag: '🇺🇸', isRtl: false },
        defaultTranslations,
        masterKeys: MASTER_LANGUAGE_KEYS,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch active languages',
    });
  }
};

// Admin: Get all languages + summary stats + master English keys
export const getAllLanguages = async (req: Request, res: Response) => {
  try {
    await ensureSeededLanguages();

    const { search, status } = req.query;
    const filter: Record<string, any> = {};

    if (status === 'active') filter.isActive = true;
    else if (status === 'inactive') filter.isActive = false;

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim();
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { nativeName: { $regex: q, $options: 'i' } },
        { code: { $regex: q, $options: 'i' } },
      ];
    }

    const [docs, allDocs] = await Promise.all([
      Language.find(filter).sort({ isDefault: -1, sortOrder: 1, name: 1 }),
      Language.find({}).sort({ isDefault: -1, sortOrder: 1, name: 1 }),
    ]);

    const total = allDocs.length;
    const active = allDocs.filter((l) => l.isActive).length;
    const inactive = total - active;
    const defaultDoc = allDocs.find((l) => l.isDefault) || allDocs[0] || null;

    const defaultTranslations: Record<string, string> = {
      ...DEFAULT_ENGLISH_TRANSLATIONS,
      ...(defaultDoc ? toPlainTranslations(defaultDoc.translations) : {}),
    };

    return res.status(200).json({
      success: true,
      data: docs.map(serializeLanguage),
      stats: {
        total,
        active,
        inactive,
        defaultLanguage: defaultDoc
          ? {
              _id: defaultDoc._id,
              name: defaultDoc.name,
              nativeName: defaultDoc.nativeName,
              code: defaultDoc.code,
              flag: defaultDoc.flag,
            }
          : null,
      },
      masterKeys: MASTER_LANGUAGE_KEYS,
      defaultTranslations,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch languages',
    });
  }
};

// Admin: Get single language
export const getLanguageById = async (req: Request, res: Response) => {
  try {
    const doc = await Language.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Language not found' });
    }
    return res.status(200).json({
      success: true,
      data: serializeLanguage(doc),
      masterKeys: MASTER_LANGUAGE_KEYS,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch language',
    });
  }
};

// Admin: Create a new language + optional translations
export const createLanguage = async (req: Request, res: Response) => {
  try {
    const {
      name,
      nativeName,
      code,
      flag,
      isRtl,
      isActive,
      isDefault,
      sortOrder,
      translations,
    } = req.body || {};

    if (!name || !String(name).trim() || !code || !String(code).trim() || !flag || !String(flag).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Name, language code, and flag emoji are required',
      });
    }

    const trimmedName = String(name).trim();
    const normalizedCode = String(code).trim().toLowerCase();

    const existing = await Language.findOne({
      $or: [{ name: trimmedName }, { code: normalizedCode }],
    });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'A language with this name or code already exists',
      });
    }

    const shouldBeDefault = Boolean(isDefault);
    if (shouldBeDefault) {
      await Language.updateMany({}, { $set: { isDefault: false } });
    }

    const created = await Language.create({
      name: trimmedName,
      nativeName: typeof nativeName === 'string' ? nativeName.trim() : '',
      code: normalizedCode,
      flag: String(flag).trim(),
      isRtl: Boolean(isRtl),
      isActive: shouldBeDefault ? true : isActive !== undefined ? Boolean(isActive) : true,
      isDefault: shouldBeDefault,
      sortOrder: typeof sortOrder === 'number' ? sortOrder : 0,
      translations: sanitizeTranslationsInput(translations),
    });

    return res.status(201).json({
      success: true,
      message: 'Language created successfully',
      data: serializeLanguage(created),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to create language',
    });
  }
};

// Admin: Update language & translations
export const updateLanguage = async (req: Request, res: Response) => {
  try {
    const doc = await Language.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Language not found' });
    }

    const {
      name,
      nativeName,
      code,
      flag,
      isRtl,
      isActive,
      isDefault,
      sortOrder,
      translations,
    } = req.body || {};

    if (typeof name === 'string' && name.trim()) doc.name = name.trim();
    if (typeof nativeName === 'string') doc.nativeName = nativeName.trim();
    if (typeof code === 'string' && code.trim()) doc.code = code.trim().toLowerCase();
    if (typeof flag === 'string' && flag.trim()) doc.flag = flag.trim();
    if (typeof isRtl === 'boolean') doc.isRtl = isRtl;
    if (typeof sortOrder === 'number') doc.sortOrder = sortOrder;

    if (translations && typeof translations === 'object') {
      doc.translations = sanitizeTranslationsInput(translations) as any;
    }

    if (typeof isDefault === 'boolean' && isDefault) {
      await Language.updateMany({ _id: { $ne: doc._id } }, { $set: { isDefault: false } });
      doc.isDefault = true;
      doc.isActive = true;
    } else if (typeof isActive === 'boolean') {
      if (doc.isDefault && !isActive) {
        return res.status(400).json({
          success: false,
          message: 'Cannot disable the default language. Set another language as default first.',
        });
      }
      doc.isActive = isActive;
    }

    await doc.save();

    return res.status(200).json({
      success: true,
      message: 'Language updated successfully',
      data: serializeLanguage(doc),
    });
  } catch (error: any) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A language with this name or code already exists',
      });
    }
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to update language',
    });
  }
};

// Admin: Toggle language enabled/disabled status
export const toggleLanguageStatus = async (req: Request, res: Response) => {
  try {
    const doc = await Language.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Language not found' });
    }

    if (doc.isDefault && doc.isActive) {
      return res.status(400).json({
        success: false,
        message: 'Cannot disable the default language. Set another language as default first.',
      });
    }

    doc.isActive = !doc.isActive;
    await doc.save();

    return res.status(200).json({
      success: true,
      message: `Language ${doc.isActive ? 'enabled' : 'disabled'}`,
      data: serializeLanguage(doc),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to toggle language status',
    });
  }
};

// Admin: Set language as default
export const setDefaultLanguage = async (req: Request, res: Response) => {
  try {
    const doc = await Language.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Language not found' });
    }

    await Language.updateMany({ _id: { $ne: doc._id } }, { $set: { isDefault: false } });
    doc.isDefault = true;
    doc.isActive = true;
    await doc.save();

    return res.status(200).json({
      success: true,
      message: `${doc.name} is now the default language`,
      data: serializeLanguage(doc),
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to set default language',
    });
  }
};

// Admin: Delete a language
export const deleteLanguage = async (req: Request, res: Response) => {
  try {
    const doc = await Language.findById(req.params.id);
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Language not found' });
    }

    if (doc.isDefault) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete the default language. Set another language as default first.',
      });
    }

    await doc.deleteOne();
    return res.status(200).json({
      success: true,
      message: 'Language deleted successfully',
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to delete language',
    });
  }
};
