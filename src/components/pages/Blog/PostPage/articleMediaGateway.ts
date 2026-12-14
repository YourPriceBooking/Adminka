import axios from 'axios';
import { PHOTO_BATCH_SIZE } from './existingArticleMedia';

// Only accept a same-origin path. Never send the Adminka bearer to Blog API.
export function resolveArticleMediaGatewayPath(value: string | undefined): string | null {
  const path = value?.trim().replace(/\/$/, '');
  if (!path || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(path)) return null;
  if (/^\/blog\/api(?:\/|$)/i.test(path)) return null;
  return path;
}

export function getArticleMediaGatewayPath(): string | null {
  return resolveArticleMediaGatewayPath(process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH);
}

export async function saveArticleMedia(
  id: string,
  data: FormData,
  adminToken: string,
  onProgress?: (message: string) => void,
): Promise<void> {
  const path = getArticleMediaGatewayPath();
  if (!path) throw new Error('The article photo gateway is not configured. Your draft is still here.');
  const endpoint = `${path}/${encodeURIComponent(id)}`;
  const options = { headers: { Authorization: `Bearer ${adminToken}` } };
  const files = data.getAll('image');
  let final = data;
  if (files.length > PHOTO_BATCH_SIZE) {
    const revision = data.get('revision');
    const manifest = data.get('media');
    if (typeof revision !== 'string' || typeof manifest !== 'string') {
      throw new Error('Missing article revision or media list. Your draft is still here.');
    }
    // Temporary batches never update the published article. A retry starts from
    // the intact original form and obtains new, single-use receipts.
    const batches: string[] = [];
    const total = Math.ceil(files.length / PHOTO_BATCH_SIZE);
    let offset = 0;
    while (files.length - offset > PHOTO_BATCH_SIZE) {
      const part = new FormData();
      part.append('mode', 'stage-photos');
      part.append('revision', revision);
      files.slice(offset, offset + PHOTO_BATCH_SIZE).forEach(file => part.append('image', file));
      onProgress?.(`Uploading batch ${batches.length + 1} of ${total}…`);
      // eslint-disable-next-line no-await-in-loop -- Keep at most one upload request in flight.
      const staged = await axios.patch(endpoint, part, options);
      const token: unknown = staged.data?.data?.batch;
      if (staged.data?.status !== 'success' || staged.data?.code !== 200 || typeof token !== 'string' ||
          !/^[a-f0-9]{64}$/.test(token) || batches.includes(token)) {
        throw new Error('A photo batch was not confirmed. Your draft is still here. Try saving again.');
      }
      batches.push(token);
      offset += PHOTO_BATCH_SIZE;
    }
    final = new FormData();
    data.forEach((value, key) => {
      if (key !== 'image' && key !== 'media') final.append(key, value);
    });
    final.append('media', JSON.stringify({ ...JSON.parse(manifest), batches }));
    files.slice(offset).forEach(file => final.append('image', file));
    onProgress?.(`Saving article (${total} of ${total})…`);
  }
  const response = await axios.patch(endpoint, final, options);
  // A missing route may be served by the SPA fallback with HTTP 200.
  if (response.data?.status !== 'success' || response.data?.code !== 200 ||
      (final !== data && response.data?.data?.result?._id !== id)) {
    throw new Error('The gateway did not confirm the photo save. Your draft is still here.');
  }
}
