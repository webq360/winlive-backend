import { Request, Response } from 'express';
import { AboutUs } from '../models/AboutUs';

async function getOrCreateAboutUs() {
  let doc = await AboutUs.findOne().sort({ updatedAt: -1 });
  if (!doc) {
    doc = await AboutUs.create({});
  }
  return doc;
}

// Public: Get About Us content for Mobile App
export const getPublicAboutUs = async (_req: Request, res: Response) => {
  try {
    const doc = await getOrCreateAboutUs();
    return res.status(200).json({
      success: true,
      data: doc,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch About Us content',
    });
  }
};

// Admin: Get About Us content
export const getAdminAboutUs = async (_req: Request, res: Response) => {
  try {
    const doc = await getOrCreateAboutUs();
    return res.status(200).json({
      success: true,
      data: doc,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch About Us content',
    });
  }
};

// Admin: Update About Us content
export const updateAdminAboutUs = async (req: Request, res: Response) => {
  try {
    const doc = await getOrCreateAboutUs();
    const {
      appName,
      tagline,
      version,
      description,
      mission,
      highlights,
      supportEmail,
      contactPhone,
      websiteUrl,
      companyName,
      copyrightText,
      privacyPolicyUrl,
      termsUrl,
      isActive,
    } = req.body || {};

    if (typeof appName === 'string' && appName.trim()) doc.appName = appName.trim();
    if (typeof tagline === 'string') doc.tagline = tagline.trim();
    if (typeof version === 'string' && version.trim()) doc.version = version.trim();
    if (typeof description === 'string') doc.description = description.trim();
    if (typeof mission === 'string') doc.mission = mission.trim();
    if (Array.isArray(highlights)) {
      doc.highlights = highlights
        .map((h) => (typeof h === 'string' ? h.trim() : ''))
        .filter((h) => h.length > 0);
    }
    if (typeof supportEmail === 'string') doc.supportEmail = supportEmail.trim();
    if (typeof contactPhone === 'string') doc.contactPhone = contactPhone.trim();
    if (typeof websiteUrl === 'string') doc.websiteUrl = websiteUrl.trim();
    if (typeof companyName === 'string') doc.companyName = companyName.trim();
    if (typeof copyrightText === 'string') doc.copyrightText = copyrightText.trim();
    if (typeof privacyPolicyUrl === 'string') doc.privacyPolicyUrl = privacyPolicyUrl.trim();
    if (typeof termsUrl === 'string') doc.termsUrl = termsUrl.trim();
    if (typeof isActive === 'boolean') doc.isActive = isActive;

    await doc.save();

    return res.status(200).json({
      success: true,
      message: 'About Us content updated successfully',
      data: doc,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to update About Us content',
    });
  }
};
