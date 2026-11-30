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
