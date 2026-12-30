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
  updatedAt: string;
  published?: string;
  through: string;
  aiDrafted: boolean;
  autoPublished?: boolean;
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
  | { action: 'save'; id: string; copy: Copy };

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

export async function requestDesk(
  adminToken: string | null,
  signal: AbortSignal,
  change?: Action & { revision: number }
): Promise<Desk> {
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
  const data: (Desk & { error?: string }) | null = await response.json().catch(() => null);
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
