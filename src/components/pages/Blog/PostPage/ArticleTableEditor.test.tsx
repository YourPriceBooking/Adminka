import { fireEvent, render, screen } from '@testing-library/react';
import ArticleTableEditor from './ArticleTableEditor';

test('an editor can type cells, add a row and insert the table', () => {
  const onSave = jest.fn();
  render(<ArticleTableEditor onSave={onSave} onCancel={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Insert table', exact: true }));
  expect(screen.getByRole('alert')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Column 1 heading'), { target: { value: 'Route' } });
  fireEvent.change(screen.getByLabelText('Column 2 heading'), { target: { value: 'Fare' } });
  fireEvent.change(screen.getByLabelText('Data row 1, column 1'), { target: { value: 'Metro' } });
  fireEvent.change(screen.getByLabelText('Data row 1, column 2'), { target: { value: '€5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add row', exact: true }));
  fireEvent.change(screen.getByLabelText('Data row 2, column 1'), { target: { value: 'Bus' } });
  fireEvent.click(screen.getByRole('button', { name: 'Insert table', exact: true }));
  expect(onSave).toHaveBeenCalledWith({ caption: '', rows: [['Route', 'Fare'], ['Metro', '€5'], ['Bus', '']] });
});

test('reopen, import a spreadsheet range and apply changes', () => {
  const onSave = jest.fn();
  render(<ArticleTableEditor initial={{ caption: 'Fares', rows: [['Route', 'Fare'], ['Bus', '€2']] }}
    onSave={onSave} onCancel={() => {}} />);
  expect((screen.getByLabelText('Data row 1, column 2') as HTMLInputElement).value).toBe('€2');
  fireEvent.click(screen.getByRole('button', { name: 'Paste from spreadsheet' }));
  fireEvent.change(screen.getByLabelText(/Paste table cells/), { target: { value: 'Route\tFare\nBus\t€3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Use pasted cells' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply table changes' }));
  expect(onSave).toHaveBeenCalledWith({ caption: 'Fares', rows: [['Route', 'Fare'], ['Bus', '€3']] });
});


test('shows the exact malformed cell and preserves it until corrected', () => {
  const onSave = jest.fn().mockReturnValueOnce('The article editor is not ready.');
  render(<ArticleTableEditor initial={{ caption: 'Costs', rows: [['Expense\tPlanning figure', 'Planning figure'], ['Bus', '€2']] }}
    onSave={onSave} onCancel={() => {}} />);
  const firstHeading = screen.getByLabelText('Column 1 heading') as HTMLInputElement;
  const insert = screen.getByRole('button', { name: 'Apply table changes' });
  fireEvent.click(insert);
  expect(screen.getByRole('alert').textContent).toContain('Column 1 heading has a tab');
  expect(document.activeElement).toBe(firstHeading);
  expect(firstHeading.value).toBe('Expense\tPlanning figure');
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(firstHeading, { target: { value: 'Expense' } });
  fireEvent.click(insert);
  expect(screen.getByRole('alert').textContent).toBe('The article editor is not ready.');
  expect((screen.getByLabelText('Data row 1, column 2') as HTMLInputElement).value).toBe('€2');
  fireEvent.click(insert);
  expect(screen.queryByRole('alert')).toBeNull();
});


test('pasting an Excel range into a cell offers import without corrupting the draft', () => {
  const onSave = jest.fn();
  render(<ArticleTableEditor initial={{ caption: 'Costs', rows: [['Expense', 'Cost'], ['Bus', '€2']] }}
    onSave={onSave} onCancel={() => {}} />);
  const cells = 'Expense\tCost\nTrain\t€7';
  const heading = screen.getByLabelText('Column 1 heading') as HTMLInputElement;
  fireEvent.paste(heading, { clipboardData: { getData: () => cells } });
  expect(heading.value).toBe('Expense');
  expect((screen.getByLabelText(/Paste table cells/) as HTMLTextAreaElement).value).toBe(cells);
  fireEvent.click(screen.getByRole('button', { name: 'Use pasted cells' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply table changes' }));
  expect(onSave).toHaveBeenCalledWith({ caption: 'Costs', rows: [['Expense', 'Cost'], ['Train', '€7']] });
});
