// Exercise the real route configuration, lazy page, private route, access
// selectors and newsroom. Only the outer shell and the HTTP boundary are fakes.
import { Suspense } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRouter } from 'routes/AppRouter';

const mockDispatch = jest.fn();

jest.mock('App', () => ({
  App: jest.requireActual('react-router-dom').Outlet,
  useAppSelector: (select: (state: unknown) => unknown) =>
    select({ auth: { access: ['Blog'], isLoggedIn: true }, enterToken: { token: 'test-editor' } }),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('components/pages/Blog/ImageUploadPage/ImageUploadPage', () => () => null);
jest.mock('components/pages/Blog/PostPage/PostPage', () => () => null);
jest.mock('pages/RegisterModalPage', () => () => null);
jest.mock('pages/mowgliBooking', () => () => null);

const notice = {
  id: 'airport-schedule-1234567890',
  publisher: 'Airport',
  date: '2027-01-01',
  category: 'Travel Alerts',
  title: 'Airport bus changes schedule',
  href: 'https://blueskypit.com/new-service/',
};
const item = {
  id: notice.id,
  notice,
  status: 'published',
  updatedAt: '2027-01-01T10:00:00Z',
  published: '2027-01-01',
  through: '2027-01-10',
  reason: '',
  aiDrafted: false,
  autoPublished: false,
  copy: {
    title: notice.title,
    country: 'United States',
    description: 'Updated departure times.',
    summary: 'A change to the airport bus timetable takes effect in January.',
    sections: [],
  },
};

test('the private Travel News route opens a live cover search without touching the publication', async () => {
  const original = global.fetch;
  const http = jest.fn();
  global.fetch = http;
  try {
    http.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        revision: 12,
        mode: 'manual',
        configured: true,
        items: [item],
        notices: [],
        events: [],
        lastScan: null,
      }),
    });
    render(
      <MemoryRouter initialEntries={['/blog/travel-news']}>
        <Suspense fallback={null}>
          <AppRouter />
        </Suspense>
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Published (1)' }, { timeout: 8000 }));
    expect(screen.getByText(/View report/).getAttribute('href')).toBe(
      `https://www.thewandered.com/travel-news/${notice.id}`
    );
    expect(screen.queryByLabelText(/Headline/)).toBeNull();
    http.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ state: 'noMatch', choices: [] }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find a photo' }));
    await screen.findByText(/No additional licensed match/);
    expect(http).toHaveBeenCalledTimes(2);
    const [url, request] = http.mock.calls[1];
    expect(url).toBe('/adminka-api/blog/travel-news/desk');
    expect(request.method).toBe('POST');
    expect(JSON.parse(String(request.body))).toEqual({
      action: 'cover',
      op: 'find',
      revision: 12,
      id: notice.id,
    });
  } finally {
    global.fetch = original;
  }
});
