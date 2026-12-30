import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TravelNews from './TravelNews';
import type { Desk, Item } from './desk';

let mockAccess = ['Blog'];
let mockToken: string | null;
const mockDispatch = jest.fn();
jest.mock('App', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ auth: { access: mockAccess }, enterToken: { token: mockToken } }),
  useAppDispatch: () => mockDispatch,
}));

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
  mockToken = 'adminka-fixture';
  global.fetch = http;
});
afterEach(() => {
  jest.restoreAllMocks();
  mockDispatch.mockReset();
  http.mockReset();
  global.fetch = originalFetch;
});

function reply(data: unknown, status = 200) {
  http.mockResolvedValueOnce({ ok: status === 200, status, json: async () => data });
}

function newsroom() {
  return (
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
  const view = render(newsroom());
  await screen.findByLabelText('Publishing mode');
  return view;
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

test('denies direct visits without Blog access and never contacts the API', () => {
  mockAccess = ['Finance'];
  render(newsroom());
  expect(screen.getByText('Menu')).toBeTruthy();
  expect(http).not.toHaveBeenCalled();
});

test('uses the signed-in account and only the same-origin gateway', async () => {
  mockAccess = ['all'];
  await login();
  expect(http).toHaveBeenCalledWith(
    '/adminka-api/blog/travel-news/desk',
    expect.objectContaining({
      credentials: 'omit',
      mode: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      method: 'GET',
      headers: { Authorization: 'Bearer adminka-fixture' },
    })
  );
  expect(screen.getByText('Check opening hours.')).toBeTruthy();
  expect(screen.getByText('Sources (0)')).toBeTruthy();
  expect(screen.queryByLabelText('Editor key')).toBeNull();
  expect(screen.queryByText(/adminka-fixture/)).toBeNull();
});

test('explains a blocked source before writing and the publication quota', async () => {
  const reason = 'Source text exceeds 33,000 characters after cleanup.';
  await login({
    ...desk,
    mode: 'auto',
    quotaMetric: 'autoPublished',
    items: [
      {
        ...report,
        aiDrafted: false,
        copy: null,
        reason,
        diagnostic: { stage: 'source', code: 'source_too_long', retry: false },
      },
    ],
  });
  expect(screen.getByText(/Automation · No draft text/)).toBeTruthy();
  expect(screen.getByText('Source check')).toBeTruthy();
  expect(screen.getByText('source_too_long')).toBeTruthy();
  expect(screen.getByText(reason)).toBeTruthy();
  expect(screen.queryByText('One-time retry')).toBeNull();
  expect(screen.queryByText('Publish saved draft')).toBeNull();
  expect(screen.getByText(/Only automatic publications count toward the quota/)).toBeTruthy();
  expect(screen.getByText(/Manually edited drafts stay private/)).toBeTruthy();
  expect(screen.getByText(/Saving edits or changing modes prevents a retry/)).toBeTruthy();
  expect(http).toHaveBeenCalledTimes(1);
});

test('shows the current fact check and keeps earlier reasons in the activity log', async () => {
  const reason = 'Opening time 9:30 AM is missing from the source.';
  const earlier = 'Missing paragraph in <b>Getting there</b>.';
  await login({
    ...desk,
    mode: 'draft',
    quotaMetric: 'autoPublished',
    items: [{ ...report, reason, diagnostic: { stage: 'facts', code: 'time', retry: true } }],
    events: [
      {
        at: report.updatedAt,
        action: 'draft',
        id: report.id,
        diagnostic: { stage: 'writer', code: 'invalid_copy', retry: false, reason: earlier },
      },
    ],
  });
  expect(screen.getByText('Fact check')).toBeTruthy();
  expect(screen.getByText('One-time retry')).toBeTruthy();
  expect(screen.getByText(reason)).toBeTruthy();
  expect(screen.getByText(/may retry an affected automated draft once/)).toBeTruthy();
  fireEvent.click(screen.getByText('Activity log (1)'));
  expect(screen.getByText('Article generation')).toBeTruthy();
  expect(screen.getByText('invalid_copy')).toBeTruthy();
  expect(screen.getByText(earlier, { exact: false })).toBeTruthy();
});

test.each([
  [
    'editor_review',
    'Editor review',
    'Check the original source and revise the draft before publishing.',
  ],
  ['check_next_scan', 'Next scan', 'Check the source again after the next scheduled scan.'],
  ['retry_once', 'One retry allowed', 'The worker may retry once if the report still qualifies.'],
  [
    'verify_duplicate',
    'Possible duplicate',
    'Compare existing coverage before publishing a separate report.',
  ],
  ['wait_for_slot', 'Waiting for capacity', 'Check again when a publication slot is available.'],
  [
    'inspect_worker',
    'Technical issue',
    'Ask the operator to inspect the worker log for this report.',
  ],
  ['none', 'No action', 'No further action is due.'],
  ['wait_for_result', 'In progress', 'Wait for processing to finish and refresh the newsroom.'],
])('explains %s on a blank draft without triggering an action', async (next, label, advice) => {
  await login({
    ...desk,
    mode: 'auto',
    items: [
      {
        ...report,
        copy: null,
        aiDrafted: false,
        reason: '',
        diagnostic: { stage: 'processing', code: 'held', retry: false, next },
      },
    ],
  });
  expect(screen.getByRole('button', { name: new RegExp(label) })).toBeTruthy();
  expect(screen.getByText('Next step')).toBeTruthy();
  expect(screen.getByText(advice)).toBeTruthy();
  expect(screen.queryByText('One-time retry')).toBeNull();
  expect(screen.queryByText('Publish saved draft')).toBeNull();
  expect(http).toHaveBeenCalledTimes(1);
});

test('routes sensitive subjects to the editor without presenting a generated report', async () => {
  const reason = 'Sensitive subject. Check the official notice and conditions manually.';
  await login({
    ...desk,
    items: [
      {
        ...report,
        copy: null,
        aiDrafted: false,
        reason,
        diagnostic: { stage: 'preflight', code: 'risk', retry: false, next: 'editor_review' },
      },
    ],
  });
  expect(screen.getByText('Eligibility check')).toBeTruthy();
  expect(screen.getByText('risk')).toBeTruthy();
  expect(screen.getByText(reason)).toBeTruthy();
  expect(screen.getByText('Editor review')).toBeTruthy();
  expect(screen.queryByText('Publish saved draft')).toBeNull();
});

test('keeps the original retry decision separate from the current editor handoff', async () => {
  const diagnostic = { stage: 'facts', code: 'time', retry: true, next: 'editor_review' };
  await login({
    ...desk,
    items: [{ ...report, diagnostic }],
    events: [
      {
        at: report.updatedAt,
        id: report.id,
        action: 'draft',
        diagnostic: { ...diagnostic, retry: false, next: 'retry_once', reason: 'Check the time.' },
      },
    ],
  });
  expect(screen.getByText('One-time retry')).toBeTruthy();
  expect(screen.getByText(report.reason)).toBeTruthy();
  expect(screen.getByText('Next step')).toBeTruthy();
  expect(screen.getByText(/revise the draft/, { selector: 'section span' })).toBeTruthy();
  fireEvent.click(screen.getByText('Activity log (1)'));
  expect(screen.getByText('Next step at the time')).toBeTruthy();
  expect(screen.getByText(/may retry once/, { selector: 'details span' })).toBeTruthy();
  expect(screen.queryByText('One retry allowed')).toBeNull();
  expect(http).toHaveBeenCalledTimes(1);
});

test('keeps the reason and code when the API sends an unknown next step', async () => {
  const diagnostic = { stage: 'review', code: 'unsupported', retry: false, next: 'toString' };
  await login({ ...desk, items: [{ ...report, diagnostic }] });
  expect(screen.getByText(report.reason)).toBeTruthy();
  expect(screen.getByText('unsupported')).toBeTruthy();
  expect(screen.queryByText('Next step')).toBeNull();
  expect(screen.queryByText('toString')).toBeNull();
});

test('does not turn an old retry decision into an instruction on a published report', async () => {
  const diagnostic = { stage: 'source', code: 'unavailable', retry: false, next: 'retry_once' };
  await login({ ...desk, items: [{ ...report, status: 'published', diagnostic }] });
  click('Published (1)');
  expect(screen.getByText(/View report/)).toBeTruthy();
  expect(screen.queryByText('Next step')).toBeNull();
  expect(screen.queryByText('One retry allowed')).toBeNull();
});

test('preserves manual drafts and old mode guidance without the new fields', async () => {
  await login({
    ...desk,
    mode: 'auto',
    items: [{ ...report, aiDrafted: false, copy: null, reason: '' }],
  });
  expect(screen.getByText(/Manual · Updated/)).toBeTruthy();
  expect(screen.getByText(/Existing drafts stay private/)).toBeTruthy();
  expect(screen.queryByText(/count toward the quota/)).toBeNull();
  expect(screen.queryByText(/may retry/)).toBeNull();
});

test('a missing session requires a fresh sign-in without sending a request', async () => {
  mockToken = null;
  render(newsroom());
  await screen.findByRole('alert');
  expect(http).not.toHaveBeenCalled();
  click('Sign in again');
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/setToken', payload: null });
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/logout' });
});

test.each([401, 403])(
  'hides private data on %i and never falls back to another API',
  async status => {
    await login();
    reply({ error: 'upstream text' }, status);
    click('Refresh');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(status === 401 ? /session has expired/ : /permission/);
    expect(screen.queryByText('Check opening hours.')).toBeNull();
    expect(screen.queryByLabelText('Publishing mode')).toBeNull();
    expect(http).toHaveBeenCalledTimes(2);
  }
);

test('a late response cannot restore private content after an account change', async () => {
  const view = await login();
  let finish: () => void = () => {};
  http.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = () => resolve({ ok: true, status: 200, json: async () => desk });
      })
  );
  click('Refresh');
  expect(screen.getByText('Working…')).toBeTruthy();
  const request = http.mock.calls[1][1] as RequestInit;
  mockToken = 'other-account';
  reply({ ...desk, items: [] });
  view.rerender(newsroom());
  expect(request.signal?.aborted).toBe(true);
  expect(screen.queryByText('Check opening hours.')).toBeNull();
  await screen.findByText('Drafts (0)');
  expect(http.mock.calls[2][1].headers.Authorization).toBe('Bearer other-account');
  await act(async () => {
    finish();
    await Promise.resolve();
  });
  expect(screen.queryByText('Check opening hours.')).toBeNull();
});

test('a missing gateway returning the SPA can be retried without accepting an HTML success', async () => {
  http.mockResolvedValueOnce({ ok: true, status: 200, json: async () => JSON.parse('<html>') });
  render(newsroom());
  expect((await screen.findByRole('alert')).textContent).toMatch(/Unexpected response/);
  reply(desk);
  click('Try again');
  await screen.findByLabelText('Publishing mode');
  expect(http).toHaveBeenCalledTimes(2);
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
  expect(http).toHaveBeenLastCalledWith(
    '/adminka-api/blog/travel-news/desk',
    expect.objectContaining({
      method: 'POST',
      mode: 'same-origin',
      redirect: 'error',
      headers: { Authorization: 'Bearer adminka-fixture', 'Content-Type': 'application/json' },
    })
  );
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
