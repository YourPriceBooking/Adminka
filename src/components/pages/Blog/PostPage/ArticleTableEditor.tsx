import { useId, useRef, useState } from 'react';
import { parseArticleTable, validateArticleTable, type ArticleTable } from './articleTable';

const ArticleTableEditor = ({ initial, onSave, onCancel }: {
  initial?: ArticleTable;
  onSave: (table: ArticleTable) => string | void;
  onCancel: () => void;
}) => {
  const id = useId();
  const [caption, setCaption] = useState(initial?.caption ?? '');
  const seed = initial?.rows ?? [['', ''], ['', '']];
  const nextKey = useRef(0);
  const [rows, setRows] = useState(() => seed.map((cells, index) => ({ key: `initial-row-${index}`, cells })));
  const [columns, setColumns] = useState(() => seed[0].map((_, index) => ({ key: `initial-column-${index}` })));
  const makeKey = () => {
    nextKey.current += 1;
    return `table-cell-axis-${nextKey.current}`;
  };
  const [input, setInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const focusCell = (row: number, column: number) => {
    fieldset.current?.querySelector<HTMLInputElement>(`[data-table-cell="${row}-${column}"]`)?.focus();
  };
  const headers = columns.length;
  const paste = () => {
    const value = parseArticleTable(input, caption);
    if (!value) {
      setError('Paste a rectangular range with column headings, at least one data row, and no merged cells.');
      return;
    }
    setRows(value.rows.map(cells => ({ key: makeKey(), cells })));
    setColumns(value.rows[0].map(() => ({ key: makeKey() })));
    setInput('');
    setImporting(false);
    setError('');
  };
  const save = () => {
    const value = { caption: caption.trim(), rows: rows.map(({ cells }) => cells.map(cell => cell.trim())) };
    const missingHeading = value.rows[0].findIndex(cell => !cell);
    if (missingHeading !== -1) {
      setError(`Column ${missingHeading + 1} needs a heading.`);
      focusCell(0, missingHeading);
      return;
    }
    for (let row = 0; row < value.rows.length; row += 1) {
      const column = value.rows[row].findIndex(cell => /[\t\r\n]/.test(cell));
      if (column !== -1) {
        const cell = row === 0 ? `Column ${column + 1} heading` : `Data row ${row}, column ${column + 1}`;
        setError(`${cell} has a tab or line break. Enter one value per cell, or use Paste from spreadsheet.`);
        focusCell(row, column);
        return;
      }
    }
    if (!validateArticleTable(value)) {
      setError('Use 2 to 12 columns, 1 to 149 data rows, and no more than 1,000 characters per cell.');
      return;
    }
    setError(onSave(value) ?? '');
  };

  return (
    <fieldset ref={fieldset} className="article-table-editor" aria-describedby={`${id}-help`}>
      <legend>{initial ? 'Edit article table' : 'Insert article table'}</legend>
      <label htmlFor={`${id}-caption`}>Caption (optional)</label>
      <input id={`${id}-caption`} value={caption} onChange={e => setCaption(e.target.value)} maxLength={200} />
      <small id={`${id}-help`}>The first row contains column headings. The first column contains row labels.</small>
      <div className="article-table-grid">
        {rows.map(({ key: rowKey, cells }, r) => (
          <div className="article-table-grid-row" key={rowKey} style={{ gridTemplateColumns: `repeat(${headers}, minmax(7rem, 1fr))` }}>
            {columns.map(({ key: columnKey }, c) => (
              <input key={columnKey} data-table-cell={`${r}-${c}`} aria-label={r === 0 ? `Column ${c + 1} heading` : `Data row ${r}, column ${c + 1}`}
                value={cells[c]} maxLength={1000} onPaste={event => {
                  const pasted = event.clipboardData.getData('text/plain');
                  if (!pasted.includes('\t')) return;
                  event.preventDefault();
                  setInput(pasted);
                  setImporting(true);
                  setError('Pasted cells are ready to import. Choose Use pasted cells to replace the draft.');
                }} onChange={event => {
                  const { value } = event.target;
                  setError('');
                  setRows(current => current.map((each, x) => x === r
                    ? { ...each, cells: each.cells.map((old, y) => y === c ? value : old) } : each));
                }} />
            ))}
          </div>
        ))}
      </div>
      <div className="inline-image-controls">
        <button type="button" disabled={rows.length >= 150} onClick={() => setRows([...rows, { key: makeKey(), cells: Array<string>(headers).fill('') }])}>Add row</button>
        <button type="button" disabled={headers >= 12} onClick={() => {
          setColumns([...columns, { key: makeKey() }]);
          setRows(rows.map(row => ({ ...row, cells: [...row.cells, ''] })));
        }}>Add column</button>
        <button type="button" disabled={rows.length <= 2} onClick={() => setRows(rows.slice(0, -1))}>Remove last row</button>
        <button type="button" disabled={headers <= 2} onClick={() => {
          setColumns(columns.slice(0, -1));
          setRows(rows.map(row => ({ ...row, cells: row.cells.slice(0, -1) })));
        }}>Remove last column</button>
        <button type="button" aria-expanded={importing} onClick={() => { setImporting(!importing); setError(''); }}>Paste from spreadsheet</button>
      </div>
      {importing && <>
        <label htmlFor={`${id}-cells`}>Paste table cells from Sheets or Excel (replaces the draft above)</label>
        <textarea id={`${id}-cells`} rows={5} value={input} onChange={e => { setInput(e.target.value); setError(''); }} />
        <div><button type="button" onClick={paste}>Use pasted cells</button></div>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="inline-image-controls">
        <button type="button" className="inline-image-action" disabled={importing} onClick={save}>{initial ? 'Apply table changes' : 'Insert table'}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </fieldset>
  );
};

export default ArticleTableEditor;
