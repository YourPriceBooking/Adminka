import axios from 'axios';
import { resolveArticleMediaGatewayPath, saveArticleMedia } from './articleMediaGateway';

jest.mock('axios', () => ({ patch: jest.fn() }));

test('normalizes a configured same-origin route prefix', () => {
  expect(resolveArticleMediaGatewayPath(' /admin-gateway/post/update-post-media/ ')).toBe('/admin-gateway/post/update-post-media');
});

test.each([
  undefined, '', '/blog/api/post/update-post-media', 'https://www.thewandered.com/blog/api',
  '//another.example/post/media', '/\\another.example', '/path/../entry', '/path/%2e%2e/entry',
  '/path?target=external', '/path#anchor', '/post/media/:id',
])('rejects an absent or invalid gateway prefix: %s', (prefix) => {
  expect(resolveArticleMediaGatewayPath(prefix)).toBeNull();
});

describe('multi-request article saves', () => {
  const http = axios as jest.Mocked<typeof axios>;
  const oldPath = process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH;
  const path = '/admin-gateway/post/update-post-media';
  const revision = '2026-12-12T10:00:00.000Z';
  const receipt = (i: number) => i.toString(16).padStart(64, '0');
  const reply = (data: object) => ({ data: { status: 'success', code: 200, data } });

  beforeEach(() => {
    process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH = path;
    http.patch.mockReset();
  });
  afterEach(() => {
    if (oldPath === undefined) delete process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH;
    else process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH = oldPath;
  });

  const form = (count: number) => {
    const data = new FormData();
    data.append('revision', revision);
    data.append('markup', '<p>Edited</p>');
    data.append('title', 'New title');
    data.append('media', JSON.stringify({ removed: [1] }));
    for (let i = 0; i < count; i += 1) data.append('image', new File(['file'], i + '.jpg'));
    return data;
  };

  test.each([12, 13, 24, 25, 30, 100])('preserves %i files with the full edit in the last request only', async count => {
    const data = form(count);
    const total = Math.ceil(count / 12);
    const batches = Array.from({ length: total - 1 }, (_, i) => receipt(i));
    batches.forEach(batch => http.patch.mockResolvedValueOnce(reply({ batch })));
    http.patch.mockResolvedValueOnce(reply({ result: { _id: 'article' } }));
    const progress = jest.fn();
    await saveArticleMedia('article', data, 'editor', progress);
    expect(http.patch).toHaveBeenCalledTimes(total);
    const sent: string[] = [];
    http.patch.mock.calls.forEach(([url, payload, config], index) => {
      expect(url).toBe(path + '/article');
      expect(config?.headers?.Authorization).toBe('Bearer editor');
      const part = payload as FormData;
      expect(part.get('revision')).toBe(revision);
      const files = part.getAll('image') as File[];
      sent.push(...files.map(file => file.name));
      if (index < total - 1) {
        expect(files).toHaveLength(12);
        expect(part.get('mode')).toBe('stage-photos');
        expect(part.has('media') || part.has('markup') || part.has('title')).toBe(false);
      } else {
        expect(files.length).toBeGreaterThan(0);
        expect(files.length).toBeLessThanOrEqual(12);
        expect(part.has('mode')).toBe(false);
        expect(part.get('title')).toBe('New title');
        expect(part.get('markup')).toBe('<p>Edited</p>');
        expect(JSON.parse(String(part.get('media')))).toEqual({ removed: [1], ...(batches.length ? { batches } : {}) });
      }
    });
    expect(sent).toEqual((data.getAll('image') as File[]).map(f => f.name));
    expect(progress).toHaveBeenCalledTimes(total === 1 ? 0 : total);
    expect(data.get('media')).toBe('{"removed":[1]}');
  });

  test('an interrupted batch leaves the original form intact for a full retry', async () => {
    const data = form(30);
    http.patch.mockResolvedValueOnce(reply({ batch: receipt(1) })).mockRejectedValueOnce(new Error('Offline'));
    await expect(saveArticleMedia('article', data, 'editor')).rejects.toThrow('Offline');
    expect(http.patch).toHaveBeenCalledTimes(2);
    expect(data.getAll('image')).toHaveLength(30);
    http.patch.mockResolvedValueOnce(reply({ batch: receipt(2) })).mockResolvedValueOnce(reply({ batch: receipt(3) }))
      .mockResolvedValueOnce(reply({ result: { _id: 'article' } }));
    await saveArticleMedia('article', data, 'editor');
    expect(JSON.parse(String((http.patch.mock.calls[4][1] as FormData).get('media'))).batches).toEqual([receipt(2), receipt(3)]);
  });

  test('an unconfirmed or duplicate receipt blocks the final save', async () => {
    http.patch.mockResolvedValueOnce({ data: '<html>Fallback</html>' });
    await expect(saveArticleMedia('article', form(13), 'editor')).rejects.toThrow('not confirmed');
    http.patch.mockResolvedValue(reply({ batch: receipt(1) }));
    await expect(saveArticleMedia('article', form(25), 'editor')).rejects.toThrow('not confirmed');
    expect(http.patch).toHaveBeenCalledTimes(3);
    expect(http.patch.mock.calls.every(([, data]) => !(data as FormData).has('markup'))).toBe(true);
  });

  test('a staged receipt cannot be mistaken for a successful publication', async () => {
    http.patch.mockResolvedValue(reply({ batch: receipt(1) }));
    await expect(saveArticleMedia('article', form(13), 'editor')).rejects.toThrow('did not confirm');
  });
});
