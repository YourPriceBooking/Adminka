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

export type Item = {
  id: string;
  status: 'draft' | 'published' | 'withdrawn';
  notice: Notice;
  copy: Copy | null;
  reason: string;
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
  items: Item[];
  notices: Notice[];
  events: { at: string; action: string; id?: string }[];
  lastScan: string | null;
};

export type Action =
  | { action: 'mode'; mode: Mode }
  | { action: 'create' | 'discard' | 'withdraw'; id: string }
  | { action: 'publish'; id: string; reviewed?: true }
  | { action: 'save'; id: string; copy: Copy };

const endpoint = 'https://www.thewandered.com/api/travel-news-desk';

export async function requestDesk(
  key: string,
  signal: AbortSignal,
  change?: Action & { revision: number }
): Promise<Desk> {
  const response = await fetch(endpoint, {
    method: change ? 'POST' : 'GET',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(change && { 'Content-Type': 'application/json' }),
    },
    ...(change && { body: JSON.stringify(change) }),
  });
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
        : 'The newsroom is unavailable. Check your editor key and try again.'
    );
  }
  if (
    !data ||
    !Number.isSafeInteger(data.revision) ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.notices) ||
    !Array.isArray(data.events)
  ) {
    throw new Error('Unexpected response from the newsroom. Refresh before making changes.');
  }
  return data;
}
