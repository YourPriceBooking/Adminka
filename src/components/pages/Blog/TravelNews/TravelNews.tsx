import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from 'App';
import { haveAccess, logout } from 'features/common';
import { selectEmailSlice as selectAdminToken, setToken } from 'features/access/tokenSlice';
import { CopyEditor } from './CopyEditor';
import { DeskAccessError, requestDesk } from './desk';
import type { Action, Desk, Diagnostic, Item, Mode, Notice } from './desk';
import s from './TravelNews.module.css';

const modes = {
  manual: 'Choose a verified notice and write a report.',
  draft: 'New reports wait in Drafts for editorial approval.',
  auto: 'Eligible new reports go live after automated checks. Existing drafts stay private.',
};
const stageNames = new Map([
  ['selection', 'Story selection'],
  ['preflight', 'Eligibility check'],
  ['editor', 'Editor decision'],
  ['source', 'Source check'],
  ['writer', 'Article generation'],
  ['facts', 'Fact check'],
  ['review', 'Editorial review'],
  ['publication', 'Publication'],
  ['processing', 'Processing'],
]);

// The worker decides what can happen next. A retry flag describes the past attempt.
const nextSteps = new Map<string, [label: string, guidance: string]>([
  [
    'editor_review',
    ['Editor review', 'Check the original source and revise the draft before publishing.'],
  ],
  ['check_next_scan', ['Next scan', 'Check the source again after the next scheduled scan.']],
  ['retry_once', ['One retry allowed', 'The worker may retry once if the report still qualifies.']],
  [
    'verify_duplicate',
    ['Possible duplicate', 'Compare existing coverage before publishing a separate report.'],
  ],
  ['wait_for_slot', ['Waiting for capacity', 'Check again when a publication slot is available.']],
  [
    'inspect_worker',
    ['Technical issue', 'Ask the operator to inspect the worker log for this report.'],
  ],
  ['none', ['No action', 'No further action is due.']],
  ['wait_for_result', ['In progress', 'Wait for processing to finish and refresh the newsroom.']],
]);

const draftStep = (item: Item) =>
  item.status === 'draft' ? nextSteps.get(item.diagnostic?.next ?? '') : undefined;

const NextStep = ({ guidance, historical }: { guidance?: string; historical?: boolean }) =>
  guidance ? (
    <span className={s.check}>
      <strong>{historical ? 'Next step at the time' : 'Next step'}</strong>
      <span>{guidance}</span>
    </span>
  ) : null;

function draftLabel(story: Item) {
  if (story.aiDrafted) return 'Drafted with AI';
  if (!story.copy && (story.diagnostic || story.reason)) return 'Automation · No draft text';
  return 'Manual';
}

const CheckDetails = ({ diagnostic }: { diagnostic: Diagnostic }) => (
  <span className={s.check}>
    <strong>{stageNames.get(diagnostic.stage) ?? 'Processing'}</strong>
    {diagnostic.retry && <span>One-time retry</span>}
    <code>{diagnostic.code}</code>
  </span>
);

const tabs = { draft: 'Drafts', published: 'Published', withdrawn: 'Withdrawn', source: 'Sources' };
type Tab = keyof typeof tabs;
const dateTime = (value: string) =>
  new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const confirmChange = (prompt: string) => window.confirm(prompt);
const discard = () => confirmChange('Discard unsaved text?');
const canEdit = (access: string[]) => access.includes('Blog') || access.includes('all');

const Source = ({ notice }: { notice: Notice }) => (
  <div className={s.source}>
    <span>
      {notice.publisher} · {notice.date} · {notice.category}
    </span>
    {notice.href.startsWith('https://') && (
      <a href={notice.href} target="_blank" rel="noopener noreferrer">
        {notice.title} ↗
      </a>
    )}
  </div>
);

const Newsroom = () => {
  const adminToken = useAppSelector(selectAdminToken);
  const dispatch = useAppDispatch();
  const [expired, setExpired] = useState(false);
  const [desk, setDesk] = useState<Desk>();
  const [viewVersion, setViewVersion] = useState(0);
  const [tab, setTab] = useState<Tab>('draft');
  const [selected, setSelected] = useState('');
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const request = useRef<AbortController>();

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    if (dirty) window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function signInAgain() {
    dispatch(setToken(null));
    dispatch(logout());
  }

  function select(next: Tab, id = '') {
    if (dirty && !discard()) return;
    setDirty(false);
    setError('');
    setMessage('');
    setSelected(id);
    setTab(next);
  }

  const load = useCallback(
    async (action?: Action & { revision: number }, refresh = false) => {
      const controller = new AbortController();
      request.current = controller;
      setPending(true);
      setError('');
      setMessage('');
      try {
        const next = await requestDesk(adminToken, controller.signal, action);
        if (controller.signal.aborted) return;
        setDesk(next);
        setViewVersion(version => version + 1);
        setDirty(false);
        if (action && action.action !== 'mode') {
          const item = next.items.find(row =>
            action.action === 'create' ? row.notice.id === action.id : row.id === action.id
          );
          if (item) {
            setTab(item.status);
            setSelected(item.id);
          }
          setMessage(
            {
              create: 'Draft created.',
              save: 'Draft saved.',
              publish: 'Report published.',
              withdraw: 'Report withdrawn.',
              discard: 'Draft discarded.',
            }[action.action]
          );
        } else if (action) {
          setMessage('Publishing mode updated.');
        } else if (refresh) {
          setMessage('Newsroom refreshed.');
        } else if (!next.items.some(item => item.status === 'draft')) {
          setTab('source');
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          if (err instanceof DeskAccessError) {
            setDesk(undefined);
            setDirty(false);
            setExpired(err.status === 401);
          }
          setError(
            err instanceof Error && !(err instanceof TypeError)
              ? err.message
              : 'Connection failed. Refresh to verify the latest state before trying again.'
          );
        }
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    },
    [adminToken]
  );

  // Reset before paint if the authenticated account changes, even during a save.
  useLayoutEffect(() => {
    setDesk(undefined);
    setDirty(false);
    setExpired(false);
    setSelected('');
    setTab('draft');
    load();
    return () => request.current?.abort();
  }, [load]);

  function run(action?: Action) {
    if (pending || (dirty && !action && !discard())) return;
    if (action && !desk) return;
    load(action && desk ? { ...action, revision: desk.revision } : undefined, Boolean(desk));
  }

  function changeMode(mode: Mode) {
    if (
      mode === 'auto' &&
      !confirmChange('Publish eligible new reports automatically without individual approval?')
    )
      return;
    run({ action: 'mode', mode });
  }

  const items = desk?.items ?? [];
  const notices =
    desk?.notices.filter(notice => !items.some(item => item.notice.id === notice.id)) ?? [];
  const rows: (Item | Notice)[] =
    tab === 'source' ? notices : items.filter(item => item.status === tab);
  const row = rows.find(entry => entry.id === selected) ?? (rows.length ? rows[0] : undefined);
  const story = row && 'notice' in row ? row : undefined;
  const notice = row && ('notice' in row ? row.notice : row);
  const feedback = (
    <div className={s.feedback}>
      {error && (
        <p role="alert" className={s.warning}>
          {error}
        </p>
      )}
      <p role="status">{pending ? 'Working…' : message}</p>
    </div>
  );

  function publish(item: Item) {
    const question = item.published
      ? 'I have checked the original source and dates. Republish this corrected report with its original publication date?'
      : 'Publish this report on The Wandered now?';
    if (confirmChange(question)) {
      run({ action: 'publish', id: item.id, ...(item.published ? { reviewed: true } : {}) });
    }
  }

  function withdraw(item: Item) {
    if (confirmChange('Remove this report from the live site and archive?')) {
      run({ action: 'withdraw', id: item.id });
    }
  }

  function discardDraft(item: Item) {
    if (confirmChange('Permanently discard this unpublished draft? This cannot be undone.')) {
      run({ action: 'discard', id: item.id });
    }
  }

  return (
    <div className={s.desk}>
      <header className={s.header}>
        <div>
          <Link
            to="/blog"
            onClick={e => {
              if (dirty && !discard()) e.preventDefault();
            }}
          >
            ← Blog
          </Link>
          <h1>Travel News</h1>
        </div>
        {desk && (
          <button type="button" disabled={pending} onClick={() => run()}>
            Refresh
          </button>
        )}
      </header>
      {!desk ? (
        <section className={s.connection} aria-label="Newsroom access">
          {feedback}
          {!pending && (
            <button
              type="button"
              className={s.primary}
              onClick={expired ? signInAgain : () => run()}
            >
              {expired ? 'Sign in again' : 'Try again'}
            </button>
          )}
        </section>
      ) : (
        <fieldset className={s.workspace} disabled={pending} aria-label="Newsroom">
          <div className={s.bar}>
            <div>
              <label htmlFor="mode">Publishing mode</label>
              <select
                id="mode"
                value={desk.mode}
                disabled={dirty}
                onChange={e => changeMode(e.target.value as Mode)}
              >
                <option value="manual">Manual</option>
                <option value="draft" disabled={!desk.configured}>
                  Draft
                </option>
                <option value="auto" disabled={!desk.configured}>
                  Auto Publish
                </option>
              </select>
            </div>
            <div>
              <p>
                {desk.mode === 'auto' && desk.quotaMetric === 'autoPublished'
                  ? 'Eligible reports go live after automated checks. Manually edited drafts stay private.'
                  : modes[desk.mode]}
              </p>
              {desk.quotaMetric === 'autoPublished' && (
                <p>
                  Only automatic publications count toward the quota.{' '}
                  {desk.mode !== 'manual' && (
                    <>
                      After a rule fix, a new scan may retry an affected automated draft once.
                      Saving edits or changing modes prevents a retry.
                    </>
                  )}
                </p>
              )}
              {!desk.configured && (
                <p className={s.warning}>AI is not configured. Manual editing is available.</p>
              )}
              <p>Last source scan · {desk.lastScan ? dateTime(desk.lastScan) : 'No scan yet'}</p>
            </div>
          </div>
          {feedback}
          <div className={s.columns}>
            <aside>
              <div className={s.filters}>
                {(Object.keys(tabs) as Tab[]).map(filter => (
                  <button
                    type="button"
                    key={filter}
                    aria-pressed={filter === tab}
                    onClick={() => {
                      if (filter !== tab) select(filter);
                    }}
                  >
                    {tabs[filter]} (
                    {filter === 'source'
                      ? notices.length
                      : items.filter(item => item.status === filter).length}
                    )
                  </button>
                ))}
              </div>
              <div className={s.list}>
                {rows.map(entry => {
                  const source = 'notice' in entry ? entry.notice : entry;
                  const step = 'notice' in entry && draftStep(entry);
                  return (
                    <button
                      type="button"
                      key={entry.id}
                      aria-pressed={row?.id === entry.id}
                      onClick={() => {
                        if (row?.id !== entry.id) select(tab, entry.id);
                      }}
                    >
                      <span>
                        {source.publisher} · {source.date}
                      </span>
                      <strong>{('copy' in entry && entry.copy?.title) || source.title}</strong>
                      {step && <span>{step[0]}</span>}
                    </button>
                  );
                })}
              </div>
            </aside>
            <section className={s.panel}>
              {notice ? (
                <Source notice={notice} />
              ) : (
                <p>
                  {tab === 'source'
                    ? 'No unused notices. Check again after the next scan.'
                    : 'Nothing here yet. Choose Sources to start a report.'}
                </p>
              )}
              {notice && !story && (
                <button
                  className={s.primary}
                  type="button"
                  onClick={() => run({ action: 'create', id: notice.id })}
                >
                  Create draft
                </button>
              )}
              {story && (
                <>
                  <p>
                    {draftLabel(story)} · Updated {dateTime(story.updatedAt)} · Feed through{' '}
                    {story.through} (New York)
                    {story.published && (
                      <>
                        {' '}
                        · Published {story.published}
                        {story.autoPublished && ' automatically'}
                      </>
                    )}
                  </p>
                  {(story.reason || story.diagnostic) && (
                    <p className={s.warning}>
                      {story.diagnostic && <CheckDetails diagnostic={story.diagnostic} />}
                      {story.reason}
                      <NextStep guidance={draftStep(story)?.[1]} />
                    </p>
                  )}
                  {story.status === 'published' ? (
                    <>
                      <h2>{story.copy?.title}</h2>
                      <p>{story.copy?.summary}</p>
                      <div className={s.row}>
                        <a
                          href={`https://www.thewandered.com/travel-news/${encodeURIComponent(
                            story.id
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View report ↗
                        </a>
                        <button type="button" className={s.danger} onClick={() => withdraw(story)}>
                          Withdraw
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <CopyEditor
                        key={`${story.id}-${viewVersion}`}
                        item={story}
                        dirty={dirty}
                        onDirty={setDirty}
                        onSave={copy => run({ action: 'save', id: story.id, copy })}
                      />
                      {story.status === 'draft' && (
                        <div className={s.row}>
                          {story.copy && (
                            <button
                              className={s.primary}
                              type="button"
                              disabled={dirty}
                              onClick={() => publish(story)}
                            >
                              {story.published
                                ? 'Republish corrected report'
                                : 'Publish saved draft'}
                            </button>
                          )}
                          {!story.published && (
                            <button
                              className={s.danger}
                              type="button"
                              disabled={dirty}
                              onClick={() => discardDraft(story)}
                            >
                              Discard draft
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          </div>
          <details className={s.history}>
            <summary>Activity log ({desk.events.length})</summary>
            {desk.events.map(event => (
              <p key={JSON.stringify([event.at, event.action, event.id])}>
                {dateTime(event.at)} · {event.action} {event.id}
                {event.diagnostic && (
                  <>
                    <CheckDetails diagnostic={event.diagnostic} />
                    {event.diagnostic.reason}
                    <NextStep
                      historical
                      guidance={nextSteps.get(event.diagnostic.next ?? '')?.[1]}
                    />
                  </>
                )}
              </p>
            ))}
          </details>
        </fieldset>
      )}
    </div>
  );
};

const TravelNews = () => {
  const access = useAppSelector(haveAccess);
  return canEdit(access) ? <Newsroom /> : <Navigate to="/menu" replace />;
};

export default TravelNews;
