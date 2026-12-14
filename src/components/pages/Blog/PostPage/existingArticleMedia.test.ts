import { hydrateArticleMedia, prepareArticleMedia, photoCounts, supportsPhotoBatches } from './existingArticleMedia';

const revision = '2026-12-12T10:00:00.000Z';
const images = Array.from({ length: 31 }, (_, i) => ({ url: 'https://res.cloudinary.com/demo/' + i + '.webp' }));
const body = images.slice(1).map(photo => '<p><img src="' + photo.url + '"></p>').join('');
const saved = hydrateArticleMedia(body, images, revision, true)!;
const cover = { alt: '', caption: '' };

function replacements(count: number) {
  const assets = Array.from({ length: count }, (_, i) => ({
    src: 'blob:selection-' + i, alt: 'Alt ' + i, caption: 'Caption ' + i,
    file: new File(['fixture'], i + '.webp', { type: 'image/webp' }),
  }));
  const html = assets.map(photo => '<p><img src="' + photo.src + '"></p>').join('');
  return { html, staged: new Map(assets.map(photo => [photo.src, photo])) };
}

test('a complete re-paste with the same 30 image URLs only changes text', () => {
  const edited = '<p>Replacement text</p>' + body;
  expect(photoCounts(edited)).toEqual({ total: 30, added: 0 });
  expect(prepareArticleMedia(edited, saved, cover, new Map())).toEqual({ markup: edited });
});

test('replacing 30 photos accounts for every original, never counts the cover or a deleted local pick', () => {
  const { html, staged } = replacements(30);
  staged.set('blob:removed', staged.get('blob:selection-0')!);
  const result = prepareArticleMedia(html, saved, cover, staged);
  expect(result).toMatchObject({ newCount: 30, totalCount: 30, removedCount: 30, requiresBatches: true });
  expect(photoCounts(html)).toEqual({ total: 30, added: 30 });
  expect(result.data?.getAll('image')).toHaveLength(30);
  const manifest = JSON.parse(String(result.data?.get('media')));
  expect(manifest.removed).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  expect(manifest.inline[12]).toEqual({ upload: 12, alt: 'Alt 12', caption: 'Caption 12', src: 'blob:selection-12' });
});

test('a mix of original photos and new picks up to 100 reopens, a 101st is refused', () => {
  const { html, staged } = replacements(70);
  expect(prepareArticleMedia(body + html, saved, cover, staged)).toMatchObject({
    totalCount: 100, newCount: 70, removedCount: 0, requiresBatches: true,
  });
  const reopened = hydrateArticleMedia(body + html, images.concat(Array.from(staged.keys(), src => ({
    url: 'https://res.cloudinary.com/other/' + src.slice(5),
  }))), revision, true);
  expect(reopened?.inline).toHaveLength(100);
  expect(prepareArticleMedia(reopened!.markup, reopened!, { ...cover, alt: 'Changed' }, new Map()))
    .toMatchObject({ newCount: 0, totalCount: 100, requiresBatches: true });
  const more = replacements(71);
  expect(() => prepareArticleMedia(body + more.html, saved, cover, more.staged)).toThrow('101 photos');
});

test('unknown pasted sources and duplicates fail without quietly removing an image', () => {
  expect(() => prepareArticleMedia(body + '<img src="https://example.org/photo.jpg">', saved, cover, new Map()))
    .toThrow('Photo 31');
  expect(() => prepareArticleMedia(body + body, saved, cover, new Map())).toThrow('duplicate');
});

test('the editor requires explicit support for large saves', () => {
  expect(supportsPhotoBatches(null)).toBe(false);
  expect(supportsPhotoBatches({ existingArticleMedia: true })).toBe(false);
  expect(supportsPhotoBatches({ articlePhotoBatches: { batchSize: 12, maxInline: 100 } })).toBe(true);
});
