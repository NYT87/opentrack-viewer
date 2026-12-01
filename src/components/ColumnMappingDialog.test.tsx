import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ColumnMappingDialog } from './ColumnMappingDialog';
import { requestMapping, useColumnMappingStore } from '../state/columnMappingStore';
import { MAPPINGS_STORAGE_KEY } from '../parsers/csv/mappingMemory';
import { readFixture } from '../test/helpers/fixtures';
import { readCsvHead } from '../parsers/csv/parseCsv';

const ask = (text = readFixture('motorsport-log.csv'), fileName = 'run.csv') =>
  requestMapping({ fileName, ...readCsvHead(text) });

beforeEach(() => localStorage.clear());
afterEach(() => act(() => useColumnMappingStore.getState().cancel()));

describe('ColumnMappingDialog (AV-1302)', () => {
  it('shows nothing until a CSV asks, then names the file, pre-maps by header and shows the first rows', async () => {
    render(<ColumnMappingDialog />);
    expect(screen.queryByRole('dialog')).toBeNull();
    let answer: ReturnType<typeof ask> | undefined;
    act(() => { answer = ask(); });
    const dialog = await screen.findByRole('dialog', { name: 'Choose the columns' });
    expect(dialog).toHaveTextContent('run.csv');
    expect(screen.getByLabelText(/What column 4, Speed \(km\/h\), holds/)).toHaveValue('speed');
    expect(screen.getByLabelText(/Unit of column 4/)).toHaveValue('kmh');
    expect(screen.getByLabelText(/What column 5, RPM, holds/)).toHaveValue('rpm');
    expect(screen.getByLabelText('Sport')).toHaveValue('motorsport');
    expect(screen.getByLabelText('Delimiter')).toHaveValue(',');
    expect(within(dialog).getAllByRole('row')).toHaveLength(11);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const mapping = await answer!;
    expect(mapping?.columns[1]).toEqual({ field: 'lat' });
    expect(mapping?.sport).toBe('motorsport');
  });

  it('remembers by default, offers the mapping again for the same header row, and can forget it', async () => {
    render(<ColumnMappingDialog />);
    act(() => { void ask(); });
    await screen.findByRole('dialog');
    await userEvent.selectOptions(screen.getByLabelText(/What column 8, Brake \(bar\), holds/), 'ignore');
    expect(screen.getByLabelText(/Remember for files with these columns/)).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const stored = localStorage.getItem(MAPPINGS_STORAGE_KEY)!;
    expect(stored).not.toMatch(/0\.82|4020/);

    act(() => { void ask(); });
    await screen.findByRole('dialog');
    expect(screen.getByLabelText(/What column 8, Brake/)).toHaveValue('ignore');
    expect(screen.getByText(/remembered choices/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Forget' }));
    expect(screen.getByLabelText(/What column 8, Brake/)).toHaveValue('brake');
    expect(localStorage.getItem(MAPPINGS_STORAGE_KEY)).toBe('{}');
    // Focus did not fall to the page with the button: Escape still reaches the dialog.
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
  });

  it('stores nothing when Remember is off', async () => {
    render(<ColumnMappingDialog />);
    act(() => { void ask(); });
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByLabelText(/Remember for files/));
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(localStorage.getItem(MAPPINGS_STORAGE_KEY)).toBeNull();
  });

  it('needs a time or a position, and says so beside the button; a field chosen twice is said too', async () => {
    render(<ColumnMappingDialog />);
    act(() => { void ask('a,b\n1,2\n3,4\n'); });
    await screen.findByRole('dialog');
    const open = screen.getByRole('button', { name: 'Open' });
    // Not `disabled`, so a keyboard reader can reach it and hear why (the form does not submit).
    expect(open).toHaveAttribute('aria-disabled', 'true');
    expect(open).toHaveAccessibleDescription(/Choose a time column, or both a latitude and a longitude/);
    await userEvent.selectOptions(screen.getByLabelText(/What column 1, a, holds/), 'lat');
    await userEvent.selectOptions(screen.getByLabelText(/What column 2, b, holds/), 'lat');
    expect(open).toHaveAccessibleDescription(/Latitude is chosen for two columns/);
    await userEvent.selectOptions(screen.getByLabelText(/What column 2, b, holds/), 'lon');
    expect(open).toHaveAttribute('aria-disabled', 'false');
  });

  it('re-reads the columns when the delimiter changes, and takes a unit', async () => {
    render(<ColumnMappingDialog />);
    act(() => { void ask('t;lat;lon;speed\n0;35,0;139,0;10,5\n1;35,1;139,1;11,5\n'); });
    await screen.findByRole('dialog');
    expect(screen.getByLabelText('Decimal separator')).toHaveValue(',');
    await userEvent.selectOptions(screen.getByLabelText('Delimiter'), 'Comma');
    expect(screen.getByLabelText(/What column 1/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Delimiter'), 'Semicolon');
    await userEvent.selectOptions(screen.getByLabelText(/What column 4, speed, holds/), 'speed');
    await userEvent.selectOptions(screen.getByLabelText(/Unit of column 4/), 'mph');
    expect(screen.getByLabelText(/Unit of column 4/)).toHaveValue('mph');
  });

  it('puts focus in the dialog, traps Tab, and Escape cancels, handing focus back', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    render(<ColumnMappingDialog />);
    let answer: ReturnType<typeof ask> | undefined;
    act(() => { answer = ask(); });
    const dialog = await screen.findByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect(answer!).resolves.toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('Cancel answers nothing, and a second request waits its turn (a track merge reads several files at once)', async () => {
    render(<ColumnMappingDialog />);
    let first: ReturnType<typeof ask> | undefined;
    act(() => { first = ask(); });
    await screen.findByRole('dialog');
    let second: ReturnType<typeof ask> | undefined;
    act(() => { second = ask(undefined, 'second.csv'); });
    // The first is still the one being answered.
    expect(screen.getByRole('dialog')).toHaveTextContent('run.csv');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await expect(first!).resolves.toMatchObject({ sport: 'motorsport' });
    expect(await screen.findByText('second.csv')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(second!).resolves.toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes when the parse is stopped', async () => {
    render(<ColumnMappingDialog />);
    const controller = new AbortController();
    let answer: Promise<unknown> | undefined;
    act(() => { answer = requestMapping({ fileName: 'x.csv', ...readCsvHead('a,b\n1,2\n') }, controller.signal); });
    await screen.findByRole('dialog');
    act(() => controller.abort());
    await expect(answer!).resolves.toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
