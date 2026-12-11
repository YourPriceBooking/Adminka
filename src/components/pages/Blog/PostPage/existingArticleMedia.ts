import type { PostImage } from './postImages';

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
  if (images.length !== embeds.length + 1 || embeds.length > 50) return null;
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
};

export async function getArticleCapabilities(baseUrl: string, signal?: AbortSignal): Promise<ArticleCapabilities | null> {
  try {
    const response = await fetch(`${baseUrl}/post/capabilities`, { cache: 'no-store', signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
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
  nodes.forEach(img => {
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
      throw new Error('An article image could not be matched to a saved or selected file. Undo the image change to save.');
    }
  });
  if (files.length > 12 || inline.length > 50) {
    throw new Error('Add up to 12 files per save, with up to 50 photos in the article body.');
  }
  const removed = saved.inline.flatMap((asset, index) => seen.has(asset.src) ? [] : [index + 1]);
  const reordered = inline.some((asset, index) => 'existing' in asset && asset.existing !== index + 1);
  if (files.length || removed.length || reordered || cover.alt !== saved.cover.alt || cover.caption !== saved.cover.caption) {
    const data = new FormData();
    data.append('markup', markup);
    data.append('revision', saved.revision);
    data.append('media', JSON.stringify(removed.length ? { cover, inline, removed } : { cover, inline }));
    files.forEach(file => data.append('image', file));
    return { data, removedCount: removed.length };
  }

  nodes.forEach((img, i) => img.setAttribute('src', saved.inline[i].originalSrc));
  return { markup: nodes.length ? template.innerHTML : markup };
}
