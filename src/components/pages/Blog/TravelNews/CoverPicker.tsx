import { useState } from 'react';
import { liveCover, photoText } from './desk';
import type { Action, CoverOp, Item, PhotoBatch, PhotoChoice } from './desk';
import s from './TravelNews.module.css';

type Props = {
  item: Item;
  disabled: boolean;
  dirty: boolean;
  onDirty: (value: boolean) => void;
  ask: (question: string) => boolean;
  preview: (op: CoverOp) => Promise<PhotoBatch | undefined>;
  confirm: (action: Extract<Action, { action: 'confirmPhoto' }>) => void;
};

const status = new Map([
  ['pending', 'No photos are ready. Search for a licensed photo.'],
  ['noSubject', 'No specific subject could be verified for a photo.'],
  ['disabled', 'Photo search is disabled.'],
  ['noMatch', 'No additional licensed match was found.'],
  ['searching', 'A search is in progress. Check again shortly.'],
  ['incomplete', 'Search incomplete. Try again later.'],
  ['interrupted', 'Search interrupted. Resume to check the remaining sources.'],
  ['http_403', 'The photo source denied access. Try again after the access pause.'],
  ['http_429', 'The photo source has rate limited searches. Try again later.'],
  ['http_503', 'The photo source is temporarily unavailable. Try again later.'],
  ['ready', 'Check the subject, source and license before you confirm.'],
]);

const Credit = ({ photo }: { photo: PhotoChoice['photo'] }) => (
    <>
      <a href={photo.href} target="_blank" rel="noopener noreferrer">{photo.title}</a> by {photo.credit}
      {' · '}<a href={photo.licenseUrl} target="_blank" rel="license noopener noreferrer">{photo.license}</a>
      {' · '}Cropped and optimized by The Wandered
      {photo.license.startsWith('CC BY-SA ') && ' · Adaptation shared under the same license'}
    </>
);

const CurrentCover = ({ item }: { item: Item }) => {
  const [failed, setFailed] = useState(false);
  const photo = liveCover(item);
  if (!item.photo) return <p>This report is live without a cover.</p>;
  if (!photo) return <p className={s.warning}>Check the current cover on the live report.</p>;
  return (
    <figure className={s.liveCover}>
      <strong>Current cover</strong>
      {failed ? <p className={s.warning}>Open the live report to check this image.</p> : (
        <img
          src={`https://www.thewandered.com${photo.src.replace(/\.webp$/, '-768.webp')}`}
          width={768} height={432} alt={photo.alt} referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      )}
      <figcaption>
        {photo.caption}<br />
        {photo.provider === 'illustration' ? 'AI illustration · The Wandered' : <Credit photo={photo} />}
      </figcaption>
    </figure>
  );
};

export const CoverPicker = ({ item, disabled, dirty, onDirty, preview, confirm, ask }: Props) => {
  const [batch, setBatch] = useState<PhotoBatch>();
  const [selected, setSelected] = useState<PhotoChoice>();
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [image, setImage] = useState<'loading' | 'ok' | 'failed'>('loading');
  const choices = batch?.choices ?? [];
  const current = choices.find(c => c.confirmed);
  const published = item.status === 'published';
  const replacingCover = published ? Boolean(item.photo) : Boolean(current);
  const photo = selected?.photo;
  const changed = !!photo && (alt !== photo.alt || caption !== photo.caption);
  const valid = photoText(alt, 180) && photoText(caption, 240);
  const state = batch?.state;
  const waiting = state === 'searching' || state === 'disabled';
  const canConfirm = !disabled && !waiting && !!selected && image === 'ok' && valid && (!selected.confirmed || changed);
  const draftHelp = disabled ? 'Save or reset the draft before choosing a photo.' :
    'Preview licensed photos for this draft. A search does not generate an illustration or publish the report.';

  function selectionStatus() {
    if (selected?.confirmed) return published ? 'Confirmed for this report.' : 'Confirmed for this draft.';
    if (published && item.photo) return 'The current cover stays live until you confirm a replacement.';
    if (current) return 'The confirmed photo stays in place until you confirm a replacement.';
    return 'This photo has not been confirmed.';
  }

  function choose(choice?: PhotoChoice, mark = false) {
    if (selected?.token !== choice?.token || selected?.preview !== choice?.preview) {
      setImage('loading');
    }
    setSelected(choice);
    setAlt(choice?.photo.alt ?? '');
    setCaption(choice?.photo.caption ?? '');
    onDirty(mark && !!choice && !choice.confirmed);
  }

  async function load(op: CoverOp) {
    const next = await preview(op);
    if (!next) return;
    setBatch(next);
    const added = next.choices.find(c => !choices.some(old => old.token === c.token));
    const replacing = op === 'next' && !!added;
    const saved = next.choices.find(c => c.confirmed);
    choose(replacing ? added : saved ?? next.choices[0], replacing && !!saved);
  }

  function submit() {
    if (!canConfirm || (selected.fixedCaption && caption !== selected.photo.caption)) return;
    if (published && !ask(
      `Update the live cover for “${item.copy?.title || item.notice.title}”? The text and publication date will stay the same.`
    )) return;
    confirm({ action: 'confirmPhoto', id: item.id, token: selected.token, alt, caption });
  }

  return (
    <fieldset className={s.cover} disabled={disabled}>
      <legend>Report cover</legend>
      {published && <CurrentCover item={item} />}
      <p>
        {published ? 'Only a confirmed choice changes the live cover. Searching for photos does not generate an illustration.' : draftHelp}
      </p>
      <div className={s.row}>
        <button type="button" disabled={dirty} onClick={() => load('view')}>
          {batch ? 'Reload photos' : 'View photos'}
        </button>
        {!waiting && choices.length < 6 && (
          <button
            type="button"
            disabled={dirty}
            onClick={() => load(choices.length ? 'next' : 'find')}
          >
            {choices.length ? 'Find another photo' : 'Find a photo'}
          </button>
        )}
      </div>
      {state && (
        <p aria-live="polite">
          {status.get(state) ?? 'The image source is unavailable. Check again later.'}
        </p>
      )}
      {choices.length > 1 && (
        <div className={s.row} role="group" aria-label="Choose a photo to preview">
          {choices.map((choice, index) => (
            <button
              type="button"
              key={choice.token}
              aria-pressed={selected?.token === choice.token}
              onClick={() => {
                if (selected?.token === choice.token) return;
                if (!changed || ask('Discard unsaved photo text?')) choose(choice, true);
              }}
            >
              Photo {index + 1}{choice.confirmed && ' · Confirmed'}
            </button>
          ))}
        </div>
      )}
      {selected && photo && (
        <>
          <figure>
            {published && <strong>Preview</strong>}
            <img
              key={selected.token}
              src={selected.preview}
              width={480}
              height={270}
              alt={alt || photo.alt}
              onLoad={event => {
                const { naturalWidth, naturalHeight } = event.currentTarget;
                setImage(naturalWidth === 480 && naturalHeight === 270 ? 'ok' : 'failed');
              }}
              onError={() => setImage('failed')}
            />
            <figcaption>
              {caption}<br />
              <Credit photo={photo} />
            </figcaption>
          </figure>
          {image === 'failed' && (
            <p role="alert" className={s.warning}>This preview failed. Choose another photo or reload the newsroom.</p>
          )}
          <p>{selectionStatus()}</p>
          <label htmlFor="cover-alt">Alternative text (ALT) · Up to 180 characters</label>
          <input
            id="cover-alt" value={alt} maxLength={180}
            onChange={e => {
              setAlt(e.target.value);
              onDirty(!selected.confirmed || e.target.value !== photo.alt || caption !== photo.caption);
            }}
          />
          <label htmlFor="cover-caption">
            Caption · {selected.fixedCaption ? 'Verified context, read only' : 'Up to 240 characters'}
          </label>
          <textarea
            id="cover-caption" rows={3} value={caption} maxLength={240} readOnly={selected.fixedCaption}
            onChange={e => {
              if (selected.fixedCaption) return;
              setCaption(e.target.value);
              onDirty(!selected.confirmed || e.target.value !== photo.caption || alt !== photo.alt);
            }}
          />
          {!valid && <p className={s.warning}>Enter plain text in both fields. Avoid links, extra spaces and line breaks.</p>}
          <div className={s.row}>
            <button
              type="button" className={s.primary} disabled={!canConfirm}
              onClick={submit}
            >
              {replacingCover && !selected.confirmed ? 'Confirm replacement' : 'Confirm photo'}
            </button>
            {dirty && <button type="button" onClick={() => choose(current ?? choices[0])}>Cancel photo changes</button>}
          </div>
          <p>{published ? 'A confirmed photo stays in place until an editor replaces it.' :
            'Confirming keeps the draft under manual review. Saving a text change requires a new cover review.'}</p>
        </>
      )}
    </fieldset>
  );
};
