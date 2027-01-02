export type Mode = 'manual' | 'draft' | 'auto';
export type Notice = {
  id: string;
  title: string;
  href: string;
  date: string;
  publisher: string;
  category: string;
};

export type Copy = {
  title: string;
  country: string;
  summary: string;
  description: string;
  sections: { heading: string; paragraphs: string[] }[];
};

export type Diagnostic = {
  stage: string;
  code: string;
  retry: boolean;
  next?: string;
};

export type Item = {
  id: string;
  status: 'draft' | 'published' | 'withdrawn';
  notice: Notice;
  copy: Copy | null;
  reason: string;
  diagnostic?: Diagnostic;
  blockClass?: 'technical' | 'risk' | 'evidence' | 'duplicate' | 'editorial';
  activeReview?: {
    status: 'fresh_evidence_editor' | 'fresh_evidence_recheck' | 'awaiting_evidence' | 'check_source';
    checkedAt?: string | null;
    endAt?: string | null;
    next: 'editor_review' | 'check_next_scan';
  };
  updatedAt: string;
  published?: string;
  through: string;
  aiDrafted: boolean;
  autoPublished?: boolean;
  photo?: ServedCover | null;
};

export type Desk = {
  revision: number;
  mode: Mode;
  configured: boolean;
  quotaMetric?: 'autoPublished';
  items: Item[];
  notices: Notice[];
  events: {
    at: string;
    action: string;
    id?: string;
    diagnostic?: Diagnostic & { reason: string };
  }[];
  lastScan: string | null;
};

export type Action =
  | { action: 'mode'; mode: Mode }
  | { action: 'create' | 'discard' | 'withdraw'; id: string }
  | { action: 'publish'; id: string; reviewed?: true }
  | { action: 'save'; id: string; copy: Copy }
  | { action: 'confirmPhoto'; id: string; token: string; alt: string; caption: string };

export type CoverOp = 'view' | 'find' | 'next';
type CoverAction = { action: 'cover'; op: CoverOp; id: string };
export type PhotoChoice = {
  token: string;
  preview: string;
  confirmed: boolean;
  fixedCaption: boolean;
  photo: {
    provider: 'publisher' | 'commons';
    title: string;
    href: string;
    alt: string;
    caption: string;
    credit: string;
    license: string;
    licenseUrl: string;
  };
};

export type PhotoBatch = { state: string; choices: PhotoChoice[] };
type ServedCover = { src: string; width: number; height: number } & (
  PhotoChoice['photo'] |
  { provider: 'illustration'; credit: string; alt: string; caption: string }
);

// Only the Adminka gateway may receive this credential.
const endpoint = '/adminka-api/blog/travel-news/desk';

export class DeskAccessError extends Error {
  constructor(readonly status: 401 | 403) {
    super(
      status === 401
        ? 'Your Adminka session has expired. Sign in again to open Travel News.'
        : 'Your account does not have permission to edit Travel News.'
    );
  }
}

async function requestJSON(
  adminToken: string | null,
  signal: AbortSignal,
  change?: (Action | CoverAction) & { revision: number }
): Promise<unknown> {
  if (!adminToken?.trim()) throw new DeskAccessError(401);
  const response = await fetch(endpoint, {
    mode: 'same-origin',
    method: change ? 'POST' : 'GET',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      ...(change && { 'Content-Type': 'application/json' }),
    },
    ...(change && { body: JSON.stringify(change) }),
  });
  if (response.status === 401 || response.status === 403) {
    throw new DeskAccessError(response.status);
  }
  const data: { error?: string } | null = await response.json().catch(() => null);
  if (response.status === 409) {
    throw new Error(
      'The newsroom changed or is busy. Copy any unsaved text, then refresh to review the latest version.'
    );
  }
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : 'The newsroom is unavailable. Check the connection and try again.'
    );
  }
  return data;
}

export async function requestDesk(
  adminToken: string | null,
  signal: AbortSignal,
  change?: Action & { revision: number }
): Promise<Desk> {
  const data = await requestJSON(adminToken, signal, change) as Desk | null;
  if (
    !data ||
    !Number.isSafeInteger(data.revision) ||
    !['manual', 'draft', 'auto'].includes(data.mode) ||
    typeof data.configured !== 'boolean' ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.notices) ||
    !Array.isArray(data.events)
  ) {
    throw new Error('Unexpected response from the newsroom. Refresh before making changes.');
  }
  return data;
}

const licenses = new Map([
  ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'],
  ['CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/'],
  ['CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
  ['CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
]);
const disallowed = /[<>\p{Cc}\p{Cf}]|https?:|www\.|\S+@\S+|^AI illustration\b/iu;
export const photoText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max &&
  value === value.trim().replace(/\s+/g, ' ') && !disallowed.test(value);

function validSource(photo: { provider: string; href: string }, source: string) {
  const { provider, href } = photo;
  if (typeof href !== 'string' || href.length > 1500 || !href.startsWith('https://')) return false;
  if (provider === 'publisher') return href === source;
  if (provider !== 'commons' || !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^/?#\\\s]+$/.test(href))
    return false;
  try {
    const file = decodeURIComponent(href.slice(href.indexOf('File:') + 5)).replace(/_/g, ' ');
    return photoText(file, 210) && !/[/\\?#]/.test(file) && /\.(?:jpe?g|png|webp)$/i.test(file);
  } catch {
    return false;
  }
}

function licensed(photo: PhotoChoice['photo'], source: string) {
  return validSource(photo, source) && photoText(photo.title, 180) && photoText(photo.credit, 160) &&
    !/^(?:unknown|anonymous|uncredited|unspecified|n\/?a)$/i.test(photo.credit) &&
    photoText(photo.alt, 180) && photoText(photo.caption, 240) &&
    licenses.has(photo.license) && licenses.get(photo.license) === photo.licenseUrl;
}

// A public image may be viewed here, but it is never a confirmation token.
// Never fetch a draft, a candidate URL, or an arbitrary path from the dashboard.
export function liveCover(item: Item) {
  const { photo } = item;
  if (item.status !== 'published' || !photo || typeof photo.src !== 'string' ||
    !/^\/travel-news\/photos\/[a-f0-9]{64}\.webp$/.test(photo.src) ||
    photo.width !== 1200 || photo.height !== 675) return undefined;
  if (photo.provider === 'illustration') {
    if (photo.credit !== 'The Wandered' || typeof photo.alt !== 'string' ||
      !photo.alt.startsWith('AI illustration for ') || !photoText(photo.caption, 240)) return undefined;
  } else if (!licensed(photo, item.notice.href)) return undefined;
  return photo;
}

// Preview bytes stay in memory. The browser never fetches a candidate from
// a remote image URL. Only the opaque choice and text return on confirmation.
function verified(choice: (Omit<PhotoChoice, 'photo'> & { photo?: PhotoChoice['photo'] }) | null, source: string) {
  const photo = choice?.photo;
  return !!photo && typeof choice.token === 'string' &&
    /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(choice.token) &&
    typeof choice.confirmed === 'boolean' && typeof choice.fixedCaption === 'boolean' &&
    typeof choice.preview === 'string' && choice.preview.length <= 1_500_000 &&
    /^data:image\/webp;base64,UklGR[A-Za-z\d+/]+=*$/.test(choice.preview) &&
    licensed(photo, source);
}

export async function requestPhotos(
  adminToken: string | null,
  signal: AbortSignal,
  item: Item,
  revision: number,
  op: CoverOp
): Promise<PhotoBatch> {
  const data = await requestJSON(adminToken, signal, {
    action: 'cover', id: item.id, revision, op,
  }) as PhotoBatch | null;
  if (
    !data || typeof data.state !== 'string' || !Array.isArray(data.choices) || data.choices.length > 6 ||
    !data.choices.every(choice => verified(choice, item.notice.href)) ||
    new Set(data.choices.map(c => c.token)).size !== data.choices.length ||
    data.choices.filter(choice => choice.confirmed).length > 1
  ) {
    throw new Error('The photo previews could not be verified. Refresh the newsroom.');
  }
  return data;
}
