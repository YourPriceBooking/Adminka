import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import Quill from 'quill';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PostPage from './PostPage';

jest.mock('App', () => ({ useAppSelector: (select: (state: unknown) => unknown) => select({ enterToken: { token: 'admin-fixture' } }) }));
jest.mock('features/blog/blogSelector', () => ({ getPost: () => ({ articleUrl: 'https://www.thewandered.com/canada/fixture' }) }));
jest.mock('features/api', () => ({ blogBaseUrl: 'https://blog.example.test' }));
jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), patch: jest.fn(), isAxiosError: () => false }));

const http = axios as jest.Mocked<typeof axios>;
const gatewayPath = '/admin-gateway/post/update-post-media';
const originalGatewayPath = process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH;

afterEach(() => {
  jest.restoreAllMocks();
  if (originalGatewayPath === undefined) delete process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH;
  else process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH = originalGatewayPath;
});

beforeEach(() => {
  process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH = gatewayPath;
  http.get.mockResolvedValue({ data: { country: [], result: [] } });
  http.patch.mockReset();
  http.patch.mockResolvedValue({ data: { status: 'success', code: 200 } });
  http.post.mockReset();
  http.post.mockRejectedValueOnce(new Error('Request did not reach server'));
  http.post.mockResolvedValue({ data: {} });
  URL.createObjectURL = jest.fn()
    .mockReturnValueOnce('blob:cover-preview')
    .mockReturnValueOnce('blob:a-preview')
    .mockReturnValueOnce('blob:a-asset')
    .mockReturnValueOnce('blob:b-preview')
    .mockReturnValueOnce('blob:b-asset');
  URL.revokeObjectURL = jest.fn();
  document.execCommand = jest.fn();
});

function renderNewPost() {
  const { container } = render(
    <MemoryRouter initialEntries={['/blog/post/new']}>
      <Routes>
        <Route path="/blog/post/:id" element={<PostPage />} />
        <Route path="/blog" element={<div>Blog posts</div>} />
      </Routes>
    </MemoryRouter>
  );
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  const file = (name: string) => new File(['fixture'], `${name}.webp`, { type: 'image/webp' });

  function choose(name: string, action: string) {
    fireEvent.change(container.querySelector('#image-upload')!, {
      target: { files: [file(name)] },
    });
    fireEvent.change(screen.getByLabelText(/alt text/i), { target: { value: `alt ${name}` } });
    fireEvent.change(screen.getByLabelText('Caption (Optional)'), { target: { value: `caption ${name}` } });
    fireEvent.click(screen.getByRole('button', { name: action }));
  }
  return { editor, choose };
}

test('new article inserts photos at the remembered cursor and submits their final order', async () => {
  const { editor, choose } = renderNewPost();

  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(editor.root.querySelectorAll('img')).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: 'Select Cover Image' }));
  await act(async () => { choose('cover', 'Set as Article Image'); });

  await act(async () => { editor.setText('First\nSecond\nThird\n', 'user'); });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  expect(screen.queryByRole('button', { name: 'Insert Image', exact: true })).toBeNull();
  act(() => {
    editor.setSelection(13, 0, 'silent');
    editor.blur();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  await act(async () => { choose('A', 'Insert Image'); });

  act(() => {
    editor.setSelection(6, 0, 'silent');
    editor.blur();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  await act(async () => { choose('B', 'Insert Image'); });

  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));

  await waitFor(() => {
    expect(http.post).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement).disabled).toBe(false);
  });
  const [endpoint, data] = http.post.mock.calls[0] as [string, FormData];
  expect(endpoint).toBe('https://blog.example.test/post/add-post');
  expect((data.getAll('image') as File[]).map(asset => asset.name)).toEqual(['cover.webp', 'B.webp', 'A.webp']);
  expect(data.getAll('alts')).toEqual(['alt cover', 'alt B', 'alt A']);
  expect(data.getAll('captions')).toEqual(['caption cover', 'caption B', 'caption A']);
  const markup = String(data.get('markup'));
  expect(markup).toContain('<p>First</p><p><img src="blob:b-asset"></p><p>Second</p><p><img src="blob:a-asset"></p><p>Third</p>');
  expect(editor.root.querySelectorAll('img')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
  await screen.findByText('Blog posts');
  const retryData = http.post.mock.calls[1][1] as FormData;
  expect(retryData.get('markup')).toBe(markup);
  expect((retryData.getAll('image') as File[]).map(asset => asset.name)).toEqual(['cover.webp', 'B.webp', 'A.webp']);
});

test('inserting at a formatted caret preserves the heading and the numbered list as a whole', async () => {
  const { editor, choose } = renderNewPost();

  await act(async () => {
    editor.clipboard.dangerouslyPasteHTML('<h2>Heading title</h2><ol><li>First item</li><li>Second item</li></ol><p>Body</p>', 'user');
    editor.setSelection(4, 0, 'silent');
    editor.blur();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  await act(async () => { choose('heading photo', 'Insert Image'); });
  expect(editor.root.querySelector('h2')?.textContent).toBe('Heading title');
  expect(editor.root.querySelector('h2')?.previousElementSibling?.querySelector('img')).not.toBeNull();

  act(() => {
    const contents = editor.getText();
    const second = contents.indexOf('Second item') + 3;
    // Quill's visible text omits image embeds, which occupy one Delta position.
    editor.setSelection(second + 1, 0, 'silent');
    editor.blur();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  await act(async () => { choose('list photo', 'Insert Image'); });

  const [list] = Array.from(editor.root.querySelectorAll('ol'));
  expect(editor.root.querySelectorAll('ol')).toHaveLength(1);
  expect(Array.from(list.querySelectorAll('li')).map(item => item.textContent)).toEqual(['First item', 'Second item']);
  expect(list.previousElementSibling?.querySelector('img')).not.toBeNull();
});

const revision = '2026-11-27T13:14:15.000Z';
const existingImageUrl = 'https://res.cloudinary.com/existing.webp';
const savedPost = {
  title: 'Published title',
  author: 'Writer',
  description: 'Published description',
  heading: 'Canada',
  country: 'canada',
  updatedAt: revision,
  markup: '<p>First</p><p><img src="blob:old"></p><p>Final</p>',
  imageUrl: [
    { url: 'https://res.cloudinary.com/cover.webp', context: { alt: 'Cover alt', caption: 'Old caption' } },
    { url: existingImageUrl, context: { alt: 'Old inline alt', caption: 'Old inline caption' } },
  ],
};

async function renderPublishedPost(existingArticleMedia: boolean, existingArticleEditorial = false,
  { removal = false, article = savedPost } = {}) {
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({
    existingArticleMedia, existingArticleEditorial, existingArticlePhotoRemoval: removal,
  }) });
  const oldFetch = global.fetch;
  global.fetch = fetchMock;
  http.get.mockImplementation(async (url: string) => ({
    data: url.includes('/post/get-by-url') ? { result: article } : {
      country: [], result: [{ name: 'Writer' }],
    },
  }));
  URL.createObjectURL = jest.fn()
    .mockReturnValueOnce('blob:preview')
    .mockReturnValueOnce('blob:staged');
  const { container } = render(
    <MemoryRouter initialEntries={['/blog/post/existing']}>
      <Routes>
        <Route path="/blog/post/:id" element={<PostPage />} />
        <Route path="/blog" element={<div>Blog posts</div>} />
      </Routes>
    </MemoryRouter>
  );

  try {
    await screen.findByAltText('Cover alt');
    return container;
  } finally {
    global.fetch = oldFetch;
  }
}

test('published article hydrates its inline image, stages a file at caret, and retains its draft when a save fails', async () => {
  const container = await renderPublishedPost(true);
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  expect(editor.root.querySelector('img')?.getAttribute('src')).toBe(existingImageUrl);
  http.patch.mockRejectedValueOnce(new Error('Network request failed'));

  act(() => {
    editor.setSelection(6, 0, 'silent');
    editor.blur();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Image into Article' }));
  const selected = new File(['fixture'], 'canada.webp', { type: 'image/webp' });
  fireEvent.change(container.querySelector('#image-upload')!, { target: { files: [selected] } });
  fireEvent.change(screen.getByLabelText('Alt Text (Required) *'), { target: { value: 'Toronto downtown' } });
  fireEvent.change(screen.getByLabelText('Caption (Optional)'), { target: { value: 'Toronto, Canada' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Insert Image', exact: true })); });
  fireEvent.change(screen.getByLabelText('Cover image caption'), { target: { value: 'Edited caption' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await waitFor(() => {
    expect(http.patch).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Update Post' }) as HTMLButtonElement).disabled).toBe(false);
  });

  const [route, body, options] = http.patch.mock.calls[0] as [string, FormData, { headers: { Authorization: string } }];
  expect(options.headers.Authorization).toBe('Bearer admin-fixture');
  expect(route).toBe(`${gatewayPath}/existing`);
  expect(body.get('revision')).toBe(revision);
  expect(body.get('title')).toBe('Published title');
  expect(body.get('author')).toBe('Writer');
  expect(body.get('description')).toBe('Published description');
  expect(body.has('articleUrl')).toBe(false);
  expect(body.has('heading')).toBe(false);
  expect(body.getAll('image')).toEqual([selected]);
  expect(String(body.get('markup'))).toContain('<p>First</p><p><img src="blob:staged"></p>');
  expect(JSON.parse(String(body.get('media')))).toEqual({
    cover: { alt: 'Cover alt', caption: 'Edited caption' },
    inline: [
      { upload: 0, src: 'blob:staged', alt: 'Toronto downtown', caption: 'Toronto, Canada' },
      { existing: 1, src: existingImageUrl },
    ],
  });
  expect(editor.root.querySelectorAll('img')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');
  expect((http.patch.mock.calls[1][1] as FormData).get('media')).toBe(body.get('media'));
});

test('text-only save uses the legacy endpoint and keeps the original inline source', async () => {
  const container = await renderPublishedPost(true);
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  act(() => { editor.insertText(5, ' changed', 'user'); });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');

  const [route, body] = http.patch.mock.calls[0];
  expect(route).toBe('https://blog.example.test/post/update-post/existing');
  expect(body).toMatchObject({ markup: '<p>First changed</p><p><img src="blob:old"></p><p>Final</p>' });
});

test('body-only saves use the authenticated editorial gateway when advertised', async () => {
  const container = await renderPublishedPost(true, true);
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  act(() => { editor.insertText(5, ' changed', 'user'); });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');

  expect(http.patch).toHaveBeenCalledTimes(1);
  const [route, body, options] = http.patch.mock.calls[0] as [string, FormData, { headers: { Authorization: string } }];
  expect(route).toBe(`${gatewayPath}/existing`);
  expect(options.headers.Authorization).toBe('Bearer admin-fixture');
  expect(body.get('mode')).toBe('editorial');
  expect(body.get('revision')).toBe(revision);
  expect(body.get('markup')).toBe('<p>First changed</p><p><img src="blob:old"></p><p>Final</p>');
  expect(body.has('media')).toBe(false);
  expect(body.has('image')).toBe(false);
  expect(body.has('heading')).toBe(false);
  expect(body.has('articleUrl')).toBe(false);
});

test('published image editing is unavailable unless explicitly supported by the backend', async () => {
  await renderPublishedPost(false);
  expect(screen.queryByRole('button', { name: 'Insert Image into Article' })).toBeNull();
  expect(screen.queryByLabelText('Cover image caption')).toBeNull();
});

test('cover-only update is multipart without any new photos', async () => {
  await renderPublishedPost(true);
  fireEvent.change(screen.getByLabelText('Cover image alt text'), { target: { value: 'Toronto skyline' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');

  const [route, body] = http.patch.mock.calls[0] as [string, FormData];
  expect(route).toBe(`${gatewayPath}/existing`);
  expect(body.getAll('image')).toHaveLength(0);
  expect(JSON.parse(String(body.get('media'))).cover).toEqual({ alt: 'Toronto skyline', caption: 'Old caption' });
});

test('an older API keeps the draft and an open editor can retry after the API update', async () => {
  const container = await renderPublishedPost(true);
  const originalFetch = global.fetch;
  const check = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ existingArticleMedia: true }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ existingArticlePhotoRemoval: true }) });
  global.fetch = check;
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  try {
    act(() => { editor.setText('No previous inline photo', 'user'); });
    const button = screen.getByRole('button', { name: 'Update Post' }) as HTMLButtonElement;
    fireEvent.click(button);
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(http.patch).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(editor.getText()).toContain('No previous inline photo');
    fireEvent.click(button);
    await screen.findByText('Blog posts');
    expect(check).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String((http.patch.mock.calls[0][1] as FormData).get('media'))).removed).toEqual([1]);
  } finally {
    global.fetch = originalFetch;
  }
});

test('cancel keeps the draft, then confirming removes the named inline photo through the gateway', async () => {
  const container = await renderPublishedPost(true, true, { removal: true });
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  act(() => { editor.setText('Keep my revised article', 'user'); });
  const button = screen.getByRole('button', { name: 'Update Post' });
  fireEvent.click(button);
  await waitFor(() => expect(confirm).toHaveBeenCalledWith('Remove 1 published photo from this article and save your changes?'));
  expect(http.patch).not.toHaveBeenCalled();
  expect(editor.getText()).toContain('Keep my revised article');
  fireEvent.click(button);
  await screen.findByText('Blog posts');
  expect(http.patch).toHaveBeenCalledTimes(1);
  const [route, body, options] = http.patch.mock.calls[0] as [string, FormData, { headers: { Authorization: string } }];
  expect(route).toBe(`${gatewayPath}/existing`);
  expect(options.headers.Authorization).toBe('Bearer admin-fixture');
  expect(body.get('revision')).toBe(revision);
  expect(body.get('markup')).toContain('Keep my revised article');
  expect(body.getAll('image')).toHaveLength(0);
  expect(JSON.parse(String(body.get('media')))).toEqual({ cover: savedPost.imageUrl[0].context, inline: [], removed: [1] });
});

test('moving two existing images sends their new order without uploads or a removal prompt', async () => {
  const second = 'https://res.cloudinary.com/second.webp';
  const article = { ...savedPost, markup: savedPost.markup + `<p><img src="${second}"></p>`,
    imageUrl: [...savedPost.imageUrl, { url: second, context: { alt: 'Second', caption: '' } }] };
  const container = await renderPublishedPost(true, true, { removal: true, article });
  const confirm = jest.spyOn(window, 'confirm');
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  act(() => { editor.clipboard.dangerouslyPasteHTML(`<p><img src="${second}"></p><p><img src="${existingImageUrl}"></p>`, 'user'); });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');
  const [route, body] = http.patch.mock.calls[0] as [string, FormData];
  expect(route).toBe(`${gatewayPath}/existing`);
  expect(JSON.parse(String(body.get('media'))).inline).toEqual([{ existing: 2, src: second }, { existing: 1, src: existingImageUrl }]);
  expect(body.has('image')).toBe(false);
  expect(confirm).not.toHaveBeenCalled();
});

test('metadata-only edits do not publish Quill normalization or detach images', async () => {
  const container = await renderPublishedPost(true, true, { removal: true });
  const confirm = jest.spyOn(window, 'confirm');
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  act(() => { editor.setText('Programmatic normalization', 'api'); });
  fireEvent.change(container.querySelector('#title')!, { target: { value: 'New SEO title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');
  const body = http.patch.mock.calls[0][1] as FormData;
  expect(body.get('mode')).toBe('editorial');
  expect(body.get('title')).toBe('New SEO title');
  expect(body.has('markup')).toBe(false);
  expect(body.has('media')).toBe(false);
  expect(confirm).not.toHaveBeenCalled();
});

test('without a configured gateway, published photo controls stay hidden and normal save still works', async () => {
  delete process.env.REACT_APP_BLOG_MEDIA_GATEWAY_PATH;
  await renderPublishedPost(true);
  expect(screen.queryByRole('button', { name: 'Insert Image into Article' })).toBeNull();
  expect(screen.queryByLabelText('Cover image caption')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');
  expect(http.patch).toHaveBeenCalledTimes(1);
  expect(http.patch.mock.calls[0][0]).toBe('https://blog.example.test/post/update-post/existing');
});

test('an HTML response from the gateway does not confirm the save or clear the draft', async () => {
  await renderPublishedPost(true);
  http.patch.mockResolvedValueOnce({ data: '<!doctype html><title>Adminka</title>' });
  const alt = screen.getByLabelText('Cover image alt text') as HTMLInputElement;
  fireEvent.change(alt, { target: { value: 'Retained alt text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await waitFor(() => {
    expect(http.patch).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Update Post' }) as HTMLButtonElement).disabled).toBe(false);
  });
  expect(alt.value).toBe('Retained alt text');
  expect(screen.queryByText('Blog posts')).toBeNull();
});


test('new article inserts and reopens a pasted table between paragraphs, then submits its markup', async () => {
  const { editor } = renderNewPost();
  await act(async () => {
    editor.clipboard.dangerouslyPasteHTML('<p>Before the table</p><p>After the table</p>', 'user');
    editor.setSelection(5, 0, 'silent');
    editor.blur();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Insert Table into Article' }));
  const submit = screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Paste from spreadsheet' }));
  fireEvent.change(screen.getByLabelText(/Paste table cells/), { target: { value: 'Expense\tCost\nBus\t€2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Use pasted cells' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Insert table', exact: true })); });
  expect(screen.queryByText('Insert article table')).toBeNull();
  expect(submit.disabled).toBe(false);
  const table = editor.root.querySelector('.ql-article-table');
  expect(table?.previousElementSibling?.textContent).toBe('Before the table');
  expect(table?.nextElementSibling?.textContent).toBe('After the table');

  fireEvent.change(screen.getByLabelText('Edit an existing article table'), { target: { value: '0' } });
  expect((screen.getByLabelText('Data row 1, column 2') as HTMLInputElement).value).toBe('€2');
  fireEvent.change(screen.getByLabelText('Data row 1, column 2'), { target: { value: '€3' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Apply table changes' })); });
  expect(editor.root.querySelectorAll('table')).toHaveLength(1);
  fireEvent.click(submit);
  await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
  const data = http.post.mock.calls[0][1] as FormData;
  expect(String(data.get('markup'))).toMatch(/Before the table.*<table>.*€3.*<\/table>.*After the table/);
  expect(data.get('country')).toBe('');
  expect(data.has('slug')).toBe(false);
});


test('switching back to Home previews and submits a root-level custom URL', async () => {
  const previousFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ customArticleSlug: true }) });
  http.get.mockResolvedValue({ data: { country: [{ country: 'Canada' }], result: [] } });
  const expectedUrl = 'https://www.thewandered.com/sample-home-route';
  http.post.mockReset();
  http.post.mockResolvedValue({ data: { data: { articleUrl: expectedUrl } } });
  try {
    renderNewPost();
    const slug = await screen.findByLabelText('Custom article link');
    const category = screen.getByRole('option', { name: 'Home (no category)' }).closest('select')!;
    fireEvent.change(category, { target: { value: 'Canada' } });
    fireEvent.change(slug, { target: { value: 'sample-home-route' } });
    expect(screen.getByText('https://www.thewandered.com/canada/sample-home-route')).toBeTruthy();
    fireEvent.change(category, { target: { value: '' } });
    expect(screen.getByText(expectedUrl)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByText('Blog posts');
    const data = http.post.mock.calls[0][1] as FormData;
    expect(data.get('country')).toBe('');
    expect(data.get('slug')).toBe('sample-home-route');
  } finally {
    global.fetch = previousFetch;
  }
});

test('pasting the body with all 30 original photos saves just the text, preserving image order', async () => {
  const photos = Array.from({ length: 30 }, (_, i) => ({
    url: 'https://res.cloudinary.com/demo/' + i + '.jpg',
    context: { alt: 'Photo ' + i, caption: 'Caption ' + i },
  }));
  const markup = photos.map(p => '<p><img src="' + p.url + '"></p>').join('');
  const article = { ...savedPost, markup, imageUrl: [savedPost.imageUrl[0], ...photos] };
  const container = await renderPublishedPost(true, true, { removal: true, article });
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  await act(async () => {
    editor.clipboard.dangerouslyPasteHTML('<p>New text</p>' + markup, 'user');
  });
  expect(screen.getByRole('status').textContent).toContain('Body photos: 30 / 50 · New files: 0');
  fireEvent.click(screen.getByRole('button', { name: 'Update Post' }));
  await screen.findByText('Blog posts');
  expect(http.patch).toHaveBeenCalledTimes(1);
  const data = http.patch.mock.calls[0][1] as FormData;
  expect(data.get('mode')).toBe('editorial');
  expect(data.get('markup')).toBe('<p>New text</p>' + markup);
  expect(data.has('image')).toBe(false);
});

test('a big edit survives both an old API and a failed batch, then saves from the same tab', async () => {
  const container = await renderPublishedPost(true, true, { removal: true });
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  let seq = 0;
  URL.createObjectURL = jest.fn(() => { seq += 1; return 'blob:pick-' + seq; });
  await act(async () => { editor.setText('Replacement text\n', 'user'); });
  for (let i = 0; i < 13; i += 1) {
    act(() => {
      editor.setSelection(editor.getLength() - 1, 0, 'silent');
      editor.blur();
    });
    fireEvent.click(screen.getByText('Insert Image into Article'));
    const file = new File(['fixture'], i + '.webp', { type: 'image/webp' });
    fireEvent.change(container.querySelector('#image-upload')!, { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText('Alt Text (Required) *'), { target: { value: 'Photo ' + i } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Insert Image', exact: true })); });
  }
  const originalFetch = global.fetch;
  const capabilities = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ existingArticleMedia: true }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ articlePhotoBatches: { batchSize: 12, maxInline: 100 } }) });
  global.fetch = capabilities;
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
  const submit = screen.getByRole('button', { name: 'Update Post' }) as HTMLButtonElement;
  try {
    await act(async () => { fireEvent.click(submit); });
    expect(capabilities).toHaveBeenCalledTimes(1);
    expect(http.patch).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();

    let interrupt: (reason: Error) => void = () => {};
    http.patch.mockImplementationOnce(() => new Promise((_resolve, reject) => { interrupt = reject; }));
    await act(async () => { fireEvent.click(submit); });
    expect(screen.getByRole('status').textContent).toContain('Uploading batch 1 of 2');
    expect(submit.disabled).toBe(true);
    expect(editor.isEnabled()).toBe(false);
    await act(async () => { interrupt(new Error('Interrupted')); });
    expect(submit.disabled).toBe(false);
    expect(editor.isEnabled()).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Body photos: 13 / 100 · New files: 13');
    expect(editor.root.querySelectorAll('img')).toHaveLength(13);

    const batch = 'a'.repeat(64);
    http.patch.mockResolvedValueOnce({ data: { status: 'success', code: 200, data: { batch } } });
    http.patch.mockResolvedValueOnce({ data: { status: 'success', code: 200, data: { result: { _id: 'existing' } } } });
    fireEvent.click(submit);
    await screen.findByText('Blog posts');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('Body photos after saving: 13.'));
    expect(http.patch).toHaveBeenCalledTimes(3);
    const final = http.patch.mock.calls[2][1] as FormData;
    expect(final.getAll('image')).toHaveLength(1);
    expect(JSON.parse(String(final.get('media')))).toMatchObject({ batches: [batch], removed: [1] });
    expect(String(final.get('markup'))).toContain('Replacement text');
  } finally {
    global.fetch = originalFetch;
  }
}, 20000);
