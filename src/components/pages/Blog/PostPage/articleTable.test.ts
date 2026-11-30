import Quill from 'quill';
import { hasUnsupportedTables, parseArticleTable, readArticleTable, tableFormat } from './articleTable';

test('spreadsheet data is rectangular and cannot supply HTML or scripts', () => {
  expect(parseArticleTable('A\tB\nOnly one', '')).toBeNull();
  expect(parseArticleTable('State\tStatus\r\nOhio\t<img src=x onerror=alert(1)>', 'Reference')).toEqual({
    caption: 'Reference', rows: [['State', 'Status'], ['Ohio', '<img src=x onerror=alert(1)>']],
  });
});

test('Quill preserves a table, caption, columns and its neighboring paragraphs after save/reopen', () => {
  const create = () => new Quill(document.createElement('div'));
  const editor = create();
  editor.setText('Before\nAfter\n');
  const data = { caption: 'Reference', rows: [['State', 'Status'], ['Ohio', '<img src=x onerror=alert(1)>']] };
  editor.insertEmbed(7, tableFormat, data);
  const markup = editor.root.innerHTML;
  expect(markup).toContain('<thead>');
  expect(markup).toContain('<th scope="row">Ohio</th>');
  expect(editor.root.querySelector('img')).toBeNull();
  expect(hasUnsupportedTables(markup)).toBe(false);
  const reopened = create();
  reopened.clipboard.dangerouslyPasteHTML(markup);
  const table = reopened.root.querySelector('.ql-article-table')!;
  expect(readArticleTable(table)).toEqual(data);
  expect(table.previousElementSibling?.textContent).toBe('Before');
  expect(table.nextElementSibling?.textContent).toBe('After');
  expect(hasUnsupportedTables('<table><tr><td><a href="https://example.com">Keep me</a></td></tr></table>')).toBe(true);
});
