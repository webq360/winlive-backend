import { RoomActionError } from './roomActionError';

export interface EntryEffectMedia {
  type: 'image' | 'video';
  url: string;
  posterUrl?: string;
  durationMs: number;
}

type EffectItem = {
  itemId?: string;
  name?: string;
  category?: string;
  image?: string;
  previewUrl?: string;
  entryMedia?: EntryEffectMedia | null;
  expiresAt?: Date | null;
};

export const entryEffectMediaFields = {
  type: { type: String, enum: ['image', 'video'] },
  url: { type: String },
  posterUrl: { type: String },
  durationMs: { type: Number, min: 1500, max: 6000 },
};

function mediaUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const url = new URL(value.trim());
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.toString() : '';
  } catch {
    return '';
  }
}

function pathMatches(url: string, pattern: RegExp) {
  return Boolean(url) && pattern.test(new URL(url).pathname);
}

const videoExtension = /\.(mp4|mov|webm|m3u8)$/i;
const unsupported = /\.(svga|zip|svg|mp3|wav|mkv)$/i;

export function entryEffectMedia(item: EffectItem): EntryEffectMedia | null {
  const legacyImage = mediaUrl(item.image);
  const preview = mediaUrl(item.previewUrl);
  const media = item.entryMedia;
  const url = mediaUrl(media?.url) || preview || legacyImage;
  if (!url || pathMatches(url, unsupported)) return null;
  const type = media?.type ?? (pathMatches(url, videoExtension) || new URL(url).pathname.includes('/video/upload/')
    ? 'video' : 'image');
  const poster = mediaUrl(media?.posterUrl) || (type === 'image' ? url
    : legacyImage !== url && !pathMatches(legacyImage, videoExtension) ? legacyImage : '');
  return {
    type, url,
    posterUrl: poster && !pathMatches(poster, unsupported) ? poster : undefined,
    durationMs: Math.max(1500, Math.min(6000, Number(media?.durationMs) || 3200)),
  };
}

export function validateEntryEffectMedia(item: EffectItem): EntryEffectMedia {
  const media = entryEffectMedia(item);
  const explicit = item.entryMedia;
  if (!media || (explicit && (!mediaUrl(explicit.url) ||
      (explicit.type !== 'image' && explicit.type !== 'video')))) {
    throw new RoomActionError(400, 'Use a public image, GIF or MP4 for the entry effect');
  }
  if (explicit?.posterUrl && (!mediaUrl(explicit.posterUrl) ||
      pathMatches(mediaUrl(explicit.posterUrl), videoExtension) ||
      pathMatches(mediaUrl(explicit.posterUrl), unsupported))) {
    throw new RoomActionError(400, 'The poster must be an image URL');
  }
  if (media.type === 'image' && pathMatches(media.url, videoExtension)) {
    throw new RoomActionError(400, 'Select video for a video URL');
  }
  if (media.type === 'video' && (pathMatches(media.url, /\.(gif|webp|png|jpe?g|avif)$/i) ||
      (explicit && pathMatches(media.url, /\.(mov|webm|m3u8)$/i)))) {
    throw new RoomActionError(400, 'Use an MP4 URL for new video effects');
  }
  if (explicit && (!Number.isInteger(explicit.durationMs) ||
      explicit.durationMs < 1500 || explicit.durationMs > 6000)) {
    throw new RoomActionError(400, 'Playback must be between 1.5 and 6 seconds');
  }
  return media;
}

export function activeEntryEffect(
  equippedId: string | null | undefined, inventory: EffectItem[] = [], now = new Date()
) {
  if (!equippedId) return null;
  const item = inventory.find(entry => entry.itemId === equippedId && entry.category === 'entry_effect');
  if (!item || (item.expiresAt && new Date(item.expiresAt) <= now)) return null;
  const media = entryEffectMedia(item);
  if (!media) return null;
  return {
    id: equippedId, name: item.name || 'Entry effect',
    image: media.posterUrl || media.url,
    previewUrl: media.type === 'video' ? media.url : '',
    entryMedia: media,
  };
}
