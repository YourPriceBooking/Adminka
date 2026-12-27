import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TravelNews from './TravelNews';
import type { Desk, Item } from './desk';

let mockAccess = ['Blog'];
jest.mock('App', () => ({ useAppSelector: () => mockAccess }));
jest.mock('features/common', () => ({ haveAccess: jest.fn() }));

const notice = {
  id: 'nps-123',
  publisher: 'National Park Service',
  date: '2026-12-27',
  category: 'National Parks',
  title: 'A new visitor center opens',
  href: 'https://www.nps.gov/example',
};
const report: Item = {
  id: 'visitor-center',
  status: 'draft',
  aiDrafted: true,
  updatedAt: '2026-12-27T16:00:00Z',
  through: '2027-01-01',
  reason: 'Check opening hours.',
  notice,
  copy: {
    title: 'Visitor center opens this winter',
    country: 'United States',
    description: 'What visitors need to know about the new services at this national park.',
    summary:
      'The new visitor center opens on Monday. Here is what visitors should know before their first trip.',
    sections: ['Getting there', 'When to visit'].map(heading => ({
      heading,
      paragraphs: ['A sample paragraph with additional details for travelers. '.repeat(8)],
    })),
  },
};
const desk: Desk = {
  revision: 21,
  mode: 'manual',
  configured: true,
  items: [report],
  notices: [notice],
  events: [],
  lastScan: null,
};

const originalFetch = global.fetch;
const http = jest.fn();
beforeEach(() => {
  mockAccess = ['Blog'];
  global.fetch = http;
});
afterEach(() => {
  jest.restoreAllMocks();
  http.mockReset();
  global.fetch = originalFetch;
});

function reply(data: unknown, status = 200) {
  http.mockResolvedValueOnce({ ok: status === 200, status, json: async () => data });
}

function open() {
  render(
    <MemoryRouter initialEntries={['/blog/travel-news']}>
      <Routes>
        <Route path="/blog/travel-news" element={<TravelNews />} />
        <Route path="/menu" element={<p>Menu</p>} />
      </Routes>
    </MemoryRouter>
  );
}

async function login(state = desk) {
  reply(state);
  open();
  fireEvent.change(screen.getByLabelText('Editor key'), { target: { value: 'editor-fixture' } });
  fireEvent.click(screen.getByRole('button', { name: 'Open desk' }));
  await screen.findByLabelText('Publishing mode');
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

test('denies direct visits without Blog access and never contacts the API', () => {
  mockAccess = ['Finance'];
  open();
  expect(screen.getByText('Menu')).toBeTruthy();
  expect(http).not.toHaveBeenCalled();
});

test('uses an isolated key, locks the desk and clears the field', async () => {
  mockAccess = ['all'];
  await login();
  expect(http).toHaveBeenCalledWith(
    'https://www.thewandered.com/api/travel-news-desk',
    expect.objectContaining({
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      method: 'GET',
      headers: { Authorization: 'Bearer editor-fixture' },
    })
  );
  expect(screen.getByText('Check opening hours.')).toBeTruthy();
  expect(screen.getByText('Sources (0)')).toBeTruthy();
  click('Lock desk');
  expect(screen.getByLabelText<HTMLInputElement>('Editor key').value).toBe('');
  expect(screen.queryByLabelText('Publishing mode')).toBeNull();
});

test('confirms auto publishing before changing modes, never touches existing drafts', async () => {
  const confirm = jest
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  await login();
  const change = () =>
    fireEvent.change(screen.getByLabelText('Publishing mode'), { target: { value: 'auto' } });
  change();
  expect(http).toHaveBeenCalledTimes(1);
  reply({ ...desk, mode: 'auto', revision: 22 });
  change();
  await screen.findByText('Publishing mode updated.');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(http.mock.calls[1][1].body))).toEqual({
    action: 'mode',
    revision: 21,
    mode: 'auto',
  });
  expect(screen.getByText('Drafts (1)')).toBeTruthy();
});

test('starts from a verified source and shows the returned draft even when its slug differs', async () => {
  await login({ ...desk, items: [], configured: false });
  expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Auto Publish' }).disabled).toBe(
    true
  );
  reply({ ...desk, revision: 22, items: [{ ...report, copy: null }] });
  click('Create draft');
  await screen.findByText('Draft created.');
  expect(JSON.parse(String(http.mock.calls[1][1].body))).toEqual({
    action: 'create',
    id: notice.id,
    revision: 21,
  });
  expect(screen.queryByText('Publish saved draft')).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>(/Headline/).value).toBe('');
});

test('retains edits on conflict and blocks publishing the unsaved copy', async () => {
  await login();
  const title = 'New visitor center opens tomorrow';
  fireEvent.change(screen.getByLabelText(/Headline/), { target: { value: title } });
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Publish saved draft' }).disabled
  ).toBe(true);
  reply({ error: 'Revision mismatch' }, 409);
  click('Save draft');
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toMatch(/newsroom changed/i);
  expect(JSON.parse(String(http.mock.calls[1][1].body))).toEqual({
    action: 'save',
    revision: 21,
    id: report.id,
    copy: { ...report.copy, title },
  });
  expect(screen.getByLabelText<HTMLInputElement>(/Headline/).value).toBe(title);
  jest.spyOn(window, 'confirm').mockReturnValue(false);
  click('Refresh');
  expect(http).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText<HTMLInputElement>(/Headline/).value).toBe(title);
});

test('publishes and withdraws using the latest revision and returned report slug', async () => {
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  await login();
  reply({ ...desk, revision: 22, items: [{ ...report, status: 'published' }] });
  click('Publish saved draft');
  const link = await screen.findByText(/View report/);
  expect(link.getAttribute('href')).toBe('https://www.thewandered.com/travel-news/visitor-center');
  expect(screen.queryByLabelText(/Headline/)).toBeNull();
  reply({ ...desk, revision: 23, items: [{ ...report, status: 'withdrawn' }] });
  click('Withdraw');
  await screen.findByText('Report withdrawn.');
  expect(JSON.parse(String(http.mock.calls[2][1].body))).toEqual({
    action: 'withdraw',
    revision: 22,
    id: report.id,
  });
  expect(screen.getByLabelText(/Headline/)).toBeTruthy();
});

test('discards a never-published draft only after confirmation', async () => {
  jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  await login();
  click('Discard draft');
  expect(http).toHaveBeenCalledTimes(1);
  reply({ ...desk, revision: 22, items: [] });
  click('Discard draft');
  await screen.findByText('Draft discarded.');
  expect(JSON.parse(String(http.mock.calls[1][1].body))).toEqual({
    action: 'discard',
    revision: 21,
    id: report.id,
  });
  expect(screen.queryByLabelText(/Headline/)).toBeNull();
});

test('requires explicit original source review to republish a corrected report', async () => {
  const confirm = jest
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const corrected = { ...report, published: '2026-12-21' };
  await login({ ...desk, items: [corrected] });
  expect(screen.queryByText('Discard draft')).toBeNull();
  click('Republish corrected report');
  expect(confirm).toHaveBeenCalledWith(
    'I have checked the original source and dates. Republish this corrected report with its original publication date?'
  );
  expect(http).toHaveBeenCalledTimes(1);
  reply({ ...desk, revision: 22, items: [{ ...corrected, status: 'published' }] });
  click('Republish corrected report');
  await screen.findByText('Report published.');
  expect(JSON.parse(String(http.mock.calls[1][1].body))).toEqual({
    action: 'publish',
    revision: 21,
    id: report.id,
    reviewed: true,
  });
});
