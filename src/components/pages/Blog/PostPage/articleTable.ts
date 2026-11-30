import Quill from 'quill';

const tableFormat = 'article-table';
export const articleTableSelector = 'div.ql-article-table';
const limits = { rows: 150, columns: 12, cell: 1000, caption: 200, input: 100_000 };

export type ArticleTable = { caption: string; rows: string[][] };

export function validateArticleTable(value: ArticleTable) {
  const width = value.rows[0]?.length ?? 0;
  return value.caption.length <= limits.caption &&
    width >= 2 && width <= limits.columns &&
    value.rows.length >= 2 && value.rows.length <= limits.rows &&
    value.rows[0].every(Boolean) &&
    value.rows.every(row => row.length === width && row.every(cell =>
      cell.length <= limits.cell && !/[\t\r\n]/.test(cell)));
}

export function parseArticleTable(input: string, caption: string): ArticleTable | null {
  if (input.length > limits.input) return null;
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const value = { caption: caption.trim(), rows: lines.map(line => line.split('\t').map(cell => cell.trim())) };
  return validateArticleTable(value) ? value : null;
}

export function readArticleTable(node: Element): ArticleTable | null {
  const table = node.querySelector('table');
  if (!table) return null;
  const value = {
    caption: table.caption?.textContent ?? '',
    rows: Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent ?? '')),
  };
  return validateArticleTable(value) ? value : null;
}

export function hasUnsupportedTables(markup: string): boolean {
  const doc = new DOMParser().parseFromString(markup, 'text/html');
  return Array.from(doc.querySelectorAll('table')).some(table => {
    const block = table.parentElement;
    return !block?.matches(articleTableSelector) || block.children.length !== 1 ||
      Array.from(table.querySelectorAll('caption,td,th')).some(cell => cell.children.length > 0) || table.querySelector('table,[rowspan],[colspan]') !== null || !readArticleTable(block);
  });
}

const Embed = Quill.import('blots/block/embed');
class ArticleTableBlot extends Embed {
  static blotName = tableFormat;

  static tagName = 'DIV';

  static className = 'ql-article-table';

  static create(value: ArticleTable) {
    const node: HTMLElement = super.create();
    node.setAttribute('contenteditable', 'false');
    const table = document.createElement('table');
    if (value.caption) table.createCaption().textContent = value.caption;
    const head = table.createTHead();
    const body = table.createTBody();
    value.rows.forEach((data, i) => {
      const row = (i === 0 ? head : body).insertRow();
      data.forEach((text, column) => {
        const heading = i === 0 || column === 0;
        const cell = document.createElement(heading ? 'th' : 'td');
        if (heading) cell.setAttribute('scope', i === 0 ? 'col' : 'row');
        cell.textContent = text;
        row.appendChild(cell);
      });
    });
    node.appendChild(table);
    return node;
  }

  static value(node: Element) { return readArticleTable(node); }
}
Quill.register(ArticleTableBlot, true);
export { tableFormat };
