import { useState } from 'react';
import type { Copy, Item } from './desk';
import s from './TravelNews.module.css';

// Inputs are controlled and represent fixed, numbered slots in the report.
const sectionSlots = ['first', 'second', 'third', 'fourth'];
const paragraphSlots = ['first', 'second', 'third'];
const emptySection = () => ({ heading: '', paragraphs: [''] });

type Props = {
  item: Item;
  dirty: boolean;
  onDirty: (dirty: boolean) => void;
  onSave: (copy: Copy) => void;
};

export const CopyEditor = ({ item, dirty, onDirty, onSave }: Props) => {
  const original = item.copy ?? {
    title: '',
    country: '',
    summary: '',
    description: '',
    sections: [emptySection(), emptySection()],
  };
  const [copy, setCopy] = useState<Copy>(original);
  const { sections } = copy;
  const count = [copy.summary, ...sections.flatMap(section => section.paragraphs)]
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  function edit(change: Partial<Copy>) {
    setCopy({ ...copy, ...change });
    onDirty(true);
  }

  function changeSection(index: number, change: Partial<Copy['sections'][number]>) {
    edit({
      sections: sections.map((section, i) => (i === index ? { ...section, ...change } : section)),
    });
  }

  return (
    <form
      className={s.editor}
      onSubmit={event => {
        event.preventDefault();
        if (dirty && count >= 120) onSave(copy);
      }}
    >
      <p>
        Write in plain English. Use one field per paragraph without links, markup or line breaks.
        The source is linked automatically.
      </p>
      <label htmlFor="headline">Headline · 20–110 characters</label>
      <input
        id="headline"
        required
        minLength={20}
        maxLength={110}
        value={copy.title}
        onChange={e => edit({ title: e.target.value })}
      />
      <label htmlFor="country">Country</label>
      <input
        id="country"
        required
        minLength={2}
        maxLength={60}
        value={copy.country}
        onChange={e => edit({ country: e.target.value })}
      />
      <label htmlFor="summary">Summary · 80–650 characters</label>
      <textarea
        id="summary"
        required
        rows={4}
        minLength={80}
        maxLength={650}
        value={copy.summary}
        onChange={e => edit({ summary: e.target.value })}
      />
      <label htmlFor="description">Search description · 65–180 characters</label>
      <textarea
        id="description"
        required
        rows={2}
        minLength={65}
        maxLength={180}
        value={copy.description}
        onChange={e => edit({ description: e.target.value })}
      />
      {sections.map(({ heading, paragraphs }, index) => (
        <div key={sectionSlots[index]} className={s.section}>
          <label htmlFor={`heading-${index}`}>Section {index + 1} heading · 4–100 characters</label>
          <input
            id={`heading-${index}`}
            required
            minLength={4}
            maxLength={100}
            value={heading}
            onChange={e => changeSection(index, { heading: e.target.value })}
          />
          {paragraphs.map((text, i) => (
            <div key={paragraphSlots[i]}>
              <label htmlFor={`paragraph-${index}-${i}`}>
                Paragraph {i + 1} · 30–1,200 characters
              </label>
              <textarea
                id={`paragraph-${index}-${i}`}
                required
                rows={5}
                minLength={30}
                maxLength={1200}
                value={text}
                onChange={e =>
                  changeSection(index, {
                    paragraphs: paragraphs.map((p, j) => (i === j ? e.target.value : p)),
                  })
                }
              />
              {paragraphs.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    changeSection(index, { paragraphs: paragraphs.filter((_, j) => i !== j) })
                  }
                >
                  Remove paragraph {i + 1}
                </button>
              )}
            </div>
          ))}
          <div className={s.row}>
            {paragraphs.length < 3 && (
              <button
                type="button"
                onClick={() => changeSection(index, { paragraphs: [...paragraphs, ''] })}
              >
                Add paragraph
              </button>
            )}
            {sections.length > 2 && (
              <button
                type="button"
                onClick={() => edit({ sections: sections.filter((_, i) => index !== i) })}
              >
                Remove section {index + 1}
              </button>
            )}
          </div>
        </div>
      ))}
      {sections.length < 4 && (
        <button type="button" onClick={() => edit({ sections: [...sections, emptySection()] })}>
          Add section
        </button>
      )}
      <div className={s.row}>
        <strong>{count} words · 120 minimum</strong>
        <button type="submit" className={s.primary} disabled={!dirty || count < 120}>
          Save draft
        </button>
        {dirty && (
          <button
            type="button"
            onClick={() => {
              setCopy(original);
              onDirty(false);
            }}
          >
            Reset changes
          </button>
        )}
      </div>
    </form>
  );
};
