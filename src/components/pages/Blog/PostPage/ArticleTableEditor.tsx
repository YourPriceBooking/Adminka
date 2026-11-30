import { useId, useState } from 'react';
import { parseArticleTable, validateArticleTable, type ArticleTable } from './articleTable';

export default function ArticleTableEditor({ initial, onSave, onCancel }: {
  initial?: ArticleTable;
  onSave: (table: ArticleTable) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [caption, setCaption] = useState(initial?.caption ?? '');
  const [rows, setRows] = useState(initial?.rows ?? [['', ''], ['', '']]);
  const [input, setInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const headers = rows[0].length;
  const paste = () => {
    const value = parseArticleTable(input, caption);
    if (!value) {
      setError('Paste a rectangular range with column headings, at least one data row, and no merged cells.');
      return;
    }
    setRows(value.rows);
    setInput('');
    setImporting(false);
    setError('');
  };
  const save = () => {
    const value = { caption: caption.trim(), rows: rows.map(row => row.map(cell => cell.trim())) };
    if (!validateArticleTable(value)) {
      setError('Enter all column headings. Use single-line cells and one to 149 data rows.');
      return;
    }
    onSave(value);
  };

  return (
    <fieldset className="article-table-editor" aria-describedby={id + '-help'}>
      <legend>{initial ? 'Edit article table' : 'Insert article table'}</legend>
      <label htmlFor={id + '-caption'}>Caption (optional)</label>
      <input id={id + '-caption'} value={caption} onChange={e => setCaption(e.target.value)} maxLength={200} />
      <small id={id + '-help'}>The first row contains column headings. The first column contains row labels.</small>
      <div className="article-table-grid">
        {rows.map((row, r) => (
          <div className="article-table-grid-row" key={r} style={{ gridTemplateColumns: `repeat(${headers}, minmax(7rem, 1fr))` }}>
            {row.map((cell, c) => (
              <input key={c} aria-label={r === 0 ? `Column ${c + 1} heading` : `Data row ${r}, column ${c + 1}`}
                value={cell} maxLength={1000} onChange={event => {
                  const value = event.target.value;
                  setRows(current => current.map((each, x) => x === r
                    ? each.map((old, y) => y === c ? value : old) : each));
                }} />
            ))}
          </div>
        ))}
      </div>
      <div className="inline-image-controls">
        <button type="button" disabled={rows.length >= 150} onClick={() => setRows([...rows, Array(headers).fill('')])}>Add row</button>
        <button type="button" disabled={headers >= 12} onClick={() => setRows(rows.map(row => [...row, '']))}>Add column</button>
        <button type="button" disabled={rows.length <= 2} onClick={() => setRows(rows.slice(0, -1))}>Remove last row</button>
        <button type="button" disabled={headers <= 2} onClick={() => setRows(rows.map(row => row.slice(0, -1)))}>Remove last column</button>
        <button type="button" aria-expanded={importing} onClick={() => { setImporting(!importing); setError(''); }}>Paste from spreadsheet</button>
      </div>
      {importing && <>
        <label htmlFor={id + '-cells'}>Paste table cells from Sheets or Excel (replaces the draft above)</label>
        <textarea id={id + '-cells'} rows={5} value={input} onChange={e => { setInput(e.target.value); setError(''); }} />
        <div><button type="button" onClick={paste}>Use pasted cells</button></div>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="inline-image-controls">
        <button type="button" className="inline-image-action" disabled={importing} onClick={save}>{initial ? 'Apply table changes' : 'Insert table'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </fieldset>
  );
}
