import type { PostImage } from './postImages';

export const PHOTO_BATCH_SIZE = 12;
export const MAX_INLINE_PHOTOS = 100;
export const LEGACY_INLINE_LIMIT = 50;

type CoverContext = { alt: string; caption: string };

type StoredImage = {
  url?: unknown;
  context?: { alt?: unknown; caption?: unknown };
};

export type ExistingMedia = {
  revision: string;
  canRemoveInline: boolean;
  markup: string;
  cover: CoverContext & { url: string };
  inline: { src: string; originalSrc: string }[];
};

const parseMarkup = (markup: string) => {
  const template = document.createElement('template');
  template.innerHTML = markup;
  return template;
};

export function existingCover(images: unknown) {
  const image = (Array.isArray(images) ? images[0] : undefined) as StoredImage | undefined;
  if (!image || typeof image.url !== 'string') return null;
  try {
    if (!['https:', 'http:'].includes(new URL(image.url).protocol)) return null;
  } catch {
    return null;
  }
  const value = image.context;
  return {
    url: image.url,
    alt: typeof value?.alt === 'string' ? value.alt : '',
    caption: typeof value?.caption === 'string' ? value.caption : '',
  };
}

export function hydrateArticleMedia(markup: string, images: unknown, updatedAt: unknown, canRemoveInline: boolean): ExistingMedia | null {
  const cover = existingCover(images);
  if (!cover || !Array.isArray(images) || typeof updatedAt !== 'string') return null;
  const validPhotoUrl = (value: string) => {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com' && !url.username && !url.password;
  };
  if (!validPhotoUrl(cover.url)) return null;
  const timestamp = new Date(updatedAt);
  if (!Number.isFinite(timestamp.getTime()) || timestamp.toISOString() !== updatedAt) return null;

  const template = parseMarkup(markup);
  const embeds = Array.from(template.content.querySelectorAll('img'));
  if (images.length !== embeds.length + 1 || embeds.length > MAX_INLINE_PHOTOS) return null;
  const inline: ExistingMedia['inline'] = [];
  const sources = new Set<string>();
  for (let index = 0; index < embeds.length; index += 1) {
    const img = embeds[index];
    const source = existingCover([images[index + 1]]);
    const originalSrc = img.getAttribute('src');
    if (!source || !validPhotoUrl(source.url) || !originalSrc || sources.has(source.url)) return null;
    sources.add(source.url);
    inline.push({ src: source.url, originalSrc });
    img.setAttribute('src', source.url);
  }

  return { revision: updatedAt, canRemoveInline, cover, markup: template.innerHTML, inline };
}

type ArticleCapabilities = {
  existingArticleMedia?: boolean;
  existingArticleEditorial?: boolean;
  existingArticlePhotoRemoval?: boolean;
  articlePhotoBatches?: { batchSize: number; maxInline: number };
};

export async function getArticleCapabilities(baseUrl: string, signal?: AbortSignal): Promise<ArticleCapabilities | null> {
  try {
    const response = await fetch(`${baseUrl}/post/capabilities`, { cache: 'no-store', signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export function supportsPhotoBatches(capabilities: ArticleCapabilities | null) {
  const limits = capabilities?.articlePhotoBatches;
  return limits?.batchSize === PHOTO_BATCH_SIZE && limits.maxInline >= MAX_INLINE_PHOTOS;
}

// The editor renders saved sources as HTTPS URLs and local picks as object URLs.
// Only count images still in the body, including after undo or a whole-body paste.
export function photoCounts(markup: string) {
  const images = markup.match(/<img\b[^>]*>/gi) ?? [];
  return { total: images.length, added: images.filter(tag => /\ssrc=["']blob:/i.test(tag)).length };
}

export function prepareArticleMedia(
  markup: string, saved: ExistingMedia, cover: CoverContext, staged: ReadonlyMap<string, PostImage>,
) {
  const template = parseMarkup(markup);
  const existing = new Map(saved.inline.map((asset, i) => [asset.src, { ...asset, index: i + 1 }]));
  const seen = new Set<string>();
  const files: File[] = [];
  const inline: ({ existing: number; src: string } | { upload: number; src: string; alt: string; caption: string })[] = [];
  const nodes = Array.from(template.content.querySelectorAll('img'));
  nodes.forEach((img, position) => {
    const src = img.getAttribute('src') ?? '';
    if (seen.has(src)) throw new Error('Each article photo can only appear once. Undo the duplicate to save.');
    seen.add(src);
    const old = existing.get(src);
    const added = staged.get(src);
    if (old) {
      inline.push({ existing: old.index, src });
    } else if (src.startsWith('blob:') && added) {
      inline.push({ upload: files.length, src, alt: added.alt, caption: added.caption });
      files.push(added.file);
    } else {
      throw new Error(`Photo ${position + 1} is not a saved or selected file. Replace it using “Insert Image into Article”. Your draft is still here.`);
    }
  });
  if (inline.length > MAX_INLINE_PHOTOS) {
    throw new Error(`The body contains ${inline.length} photos. Remove ${inline.length - MAX_INLINE_PHOTOS} to reach the limit of ${MAX_INLINE_PHOTOS}. Your draft is still here.`);
  }
  const removed = saved.inline.flatMap((asset, index) => seen.has(asset.src) ? [] : [index + 1]);
  const reordered = inline.some((asset, index) => 'existing' in asset && asset.existing !== index + 1);
  if (files.length || removed.length || reordered || cover.alt !== saved.cover.alt || cover.caption !== saved.cover.caption) {
    const data = new FormData();
    data.append('markup', markup);
    data.append('revision', saved.revision);
    data.append('media', JSON.stringify(removed.length ? { cover, inline, removed } : { cover, inline }));
    files.forEach(file => data.append('image', file));
    return {
      data, removedCount: removed.length, newCount: files.length, totalCount: inline.length,
      requiresBatches: files.length > PHOTO_BATCH_SIZE || inline.length > LEGACY_INLINE_LIMIT,
    };
  }

  nodes.forEach((img, i) => img.setAttribute('src', saved.inline[i].originalSrc));
  return { markup: nodes.length ? template.innerHTML : markup };
}
