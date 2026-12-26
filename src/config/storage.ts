import type { CloudinaryUploadResult } from './cloudinary';
import { uploadToLocal, deleteFromLocal, getRequestBaseUrl } from './localStorage';

export type StorageProvider = 'local';

export interface StorageUploadResult extends CloudinaryUploadResult {
  provider: StorageProvider;
}

export { getRequestBaseUrl };

export const getActiveStorageProvider = (): StorageProvider => 'local';

export const isStorageConfigured = (): boolean => true;

export const uploadToStorage = async (
  file: Express.Multer.File | string | Buffer,
  folder: string = 'general',
  _customTransformations: Record<string, any>[] = [],
  baseUrl?: string
): Promise<StorageUploadResult> => {
  return uploadToLocal(file, folder, baseUrl);
};

export const uploadBase64ToStorage = async (
  base64String: string,
  folder: string = 'general',
  _customTransformations: Record<string, any>[] = [],
  baseUrl?: string
): Promise<StorageUploadResult> => {
  let formatted = base64String.trim();
  if (
    !formatted.startsWith('data:image') &&
    !formatted.startsWith('data:video') &&
    !formatted.startsWith('data:audio')
  ) {
    formatted = `data:image/jpeg;base64,${formatted}`;
  }
  return uploadToLocal(formatted, folder, baseUrl);
};

export const deleteFromStorage = async (keyOrPublicId: string): Promise<boolean> => {
  return deleteFromLocal(keyOrPublicId);
};
