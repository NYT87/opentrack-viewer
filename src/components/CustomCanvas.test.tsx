import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FAILING, NOT_A_FONT, fontFile, stubFonts } from '../test/helpers/fonts';
import { CustomCanvas } from './CustomCanvas';
import { makeActivity } from '../test/helpers/activity';
import type { Activity } from '../domain/activity';
import { LAYOUT_FILE_MAX_BYTES } from '../overlay/staticImage';
import { usePersonalStore } from '../state/personalStore';
import { buildOverlayTimeline } from '../overlay/timeline';

const T0 = Date.parse('2026-09-24T08:00:00Z');
const ride = (extra: (i: number) => object = () => ({})): Activity =>
  makeActivity(Array.from({ length: 61 }, (_, i) => ({ time: new Date(T0 + i * 1000), lat: 46 + (i * 5) / 111_320, lon: 7, ...extra(i) })));

let saved: Blob[] = [];

beforeEach(() => {
  saved = [];
  usePersonalStore.getState().clear();
  // jsdom draws nothing: a context that answers every call, so the renderer runs,
  // and measures a text in proportion to its font, as a browser does.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    let font = '16px sans-serif';
    return new Proxy(
      {},
      {
        get: (_target, key: string) =>
          key === 'font'
            ? font
            : key === 'measureText'
              ? (text: string) => ({ width: text.length * Number(/([\d.]+)px/.exec(font)?.[1] ?? 16) * (font.includes('"Oswald"') ? 1.1 : 0.55) })
              : () => undefined,
        set: (_target, key: string, value: unknown) => {
          if (key === 'font') font = String(value);
          return true;
        },
      },
    );
  }) as never);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => (saved.push(blob), 'blob:x'), revokeObjectURL: () => {} }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setup = (activity: Activity = ride()) =>
  render(<CustomCanvas activity={activity} offsetSeconds={0} units="metric" readerTimeZone="UTC" />);
const region = () => screen.getByRole('region', { name: 'Custom canvas' });
const elements = () => within(region()).queryByRole('list', { name: 'Elements on the canvas' });
// The names, not the Remove beside each.
const names = () =>
  elements() ? within(elements()!).getAllByRole('button').filter((button) => button.hasAttribute('aria-pressed')).map((button) => button.textContent) : [];
const add = async (label: string) => {
  await userEvent.selectOptions(within(region()).getByLabelText('Add'), within(region()).getByRole('option', { name: label }));
  await userEvent.click(within(region()).getByRole('button', { name: 'Add to the canvas' }));
};
const editor = () => within(region()).getByRole('group', { name: /^Selected:/ });
const field = (label: string) => within(editor()).getByLabelText(label) as HTMLInputElement;
const layoutJson = async () => {
  await userEvent.click(within(region()).getByRole('button', { name: 'Save layout' }));
  return JSON.parse(await saved.at(-1)!.text()) as { image: { width: number; height: number }; template: { components: Record<string, unknown>[] } };
};

describe('the custom canvas\u2019s privacy trim (AV-1022, TD-091)', () => {
  const trimField = () => within(region()).queryByRole('group', { name: 'Privacy trim' });

  it('is offered while the canvas draws a route, and not before', async () => {
    setup();
    expect(trimField()).toBeNull();
    await add('Route with position');
    expect(trimField()).not.toBeNull();
    // Taking the route away takes the offer with it.
    await userEvent.click(within(region()).getByRole('button', { name: /Remove/ }));
    expect(trimField()).toBeNull();
  });

  it('is kept in the layout file as the two shares and opens again with them; a layout without one opens with none', async () => {
    setup();
    await add('Route with position');
    const group = trimField()!;
    fireEvent.change(within(group).getByLabelText('Hide from the start (%)'), { target: { value: '8' } });
    fireEvent.change(within(group).getByLabelText('Hide from the end (%)'), { target: { value: '12.5' } });
    const json = await layoutJson();
    expect((json.template as { privacyTrim?: unknown }).privacyTrim).toEqual({ start: 0.08, end: 0.125 });
    // Nothing of the activity: no place and no time.
    expect(JSON.stringify(json)).not.toMatch(/"(lat|lon|time)"/);

    // A fresh canvas opens the file with the trim in it.
    const text = JSON.stringify(json);
    document.body.innerHTML = '';
    setup();
    await add('Route with position');
    fireEvent.change(screen.getByTestId('canvas-layout-input'), { target: { files: [new File([text], 'layout.json', { type: 'application/json' })] } });
    expect(await screen.findByText(/Opened the layout in layout.json/)).toBeInTheDocument();
    expect(within(trimField()!).getByLabelText('Hide from the start (%)')).toHaveValue(8);
    expect(within(trimField()!).getByLabelText('Hide from the end (%)')).toHaveValue(12.5);

    const plain = JSON.parse(text);
    delete plain.template.privacyTrim;
    fireEvent.change(screen.getByTestId('canvas-layout-input'), { target: { files: [new File([JSON.stringify(plain)], 'plain.json', { type: 'application/json' })] } });
    expect(await screen.findByText(/Opened the layout in plain.json/)).toBeInTheDocument();
    await add('Route with position');
    expect(within(trimField()!).getByLabelText('Hide from the start (%)')).toHaveValue(0);
  });

  it('still draws the 300 m ride at the widest trim, so the field says nothing is hidden away', async () => {
    setup();
    await add('Route with position');
    const group = trimField()!;
    fireEvent.change(within(group).getByLabelText('Hide from the start (%)'), { target: { value: '45' } });
    fireEvent.change(within(group).getByLabelText('Hide from the end (%)'), { target: { value: '45' } });
    expect(within(group).queryByRole('status')).toBeNull();
  });
});

describe('the custom canvas (AV-1011)', () => {
  it('refuses an oversized layout without reading its contents', async () => {
    setup();
    const file = new File(['{}'], 'large.json', { type: 'application/json' });
    Object.defineProperty(file, 'size', { value: LAYOUT_FILE_MAX_BYTES + 1 });
    const read = vi.spyOn(file, 'text');
    fireEvent.change(screen.getByTestId('canvas-layout-input'), { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('too large to be a layout');
    expect(read).not.toHaveBeenCalled();
  });
  it('links to the component documentation, in a new tab that cannot reach this page (AV-1017)', () => {
    setup();
    const link = within(region()).getByRole('link', { name: /Write your own component \(documentation\)/ });
    expect(link).toHaveAttribute('href', 'https://github.com/NYT87/opentrack-viewer/blob/main/docs/components/README.md');
    expect(link).toHaveAttribute('target', '_blank');
    const rel = link.getAttribute('rel')!.split(/\s+/);
    expect(rel).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    // Said to a screen reader too, not only seen.
    expect(link).toHaveAccessibleName(/opens in a new tab/);
  });

  it('starts empty, adds a live figure and selects it', async () => {
    setup();
    expect(region()).toHaveTextContent('The canvas is empty');
    await add('Speed');
    expect(names()).toEqual(['Speed']);
    expect(editor()).toHaveAccessibleName('Selected: Speed');
    expect(field('From the left (%)').value).toBe('4');
  });

  it('offers what the activity lacks as unavailable, with the reason', () => {
    setup();
    const option = within(region()).getByRole('option', { name: /Heart rate \(not in this activity\)/ });
    expect(option).toBeDisabled();
    const lines = within(within(region()).getByRole('list', { name: 'Not in this activity' })).getAllByRole('listitem');
    // AV-1020: each reason once, after every name it rules out, in the Add list's order.
    const heart = lines.find((line) => /This activity has no heart rate\.$/.test(line.textContent ?? ''))!;
    expect(heart.textContent).toMatch(/^Heart rate, Max heart rate so far, Heart rate gauge, Heart rate zones,.*Heart rate against time, Max heart rate so far \(Any sport\): This activity has no heart rate\.$/);
    expect(lines.filter((line) => /no heart rate/.test(line.textContent ?? ''))).toHaveLength(1);
  });

  it('places by position fields, nudges and arrow keys, and resizes, always inside the frame', async () => {
    setup();
    await add('Distance');
    fireEvent.change(field('From the left (%)'), { target: { value: '200' } });
    fireEvent.blur(field('From the left (%)'));
    expect(Number(field('From the left (%)').value)).toBeLessThan(100);
    fireEvent.change(field('From the left (%)'), { target: { value: '50' } });
    fireEvent.blur(field('From the left (%)'));
    await userEvent.click(within(editor()).getByRole('button', { name: 'Move right' }));
    expect(field('From the left (%)').value).toBe('51');
    within(region()).getByRole('group', { name: /^Canvas preview/ }).focus();
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    expect(field('From the left (%)').value).toBe('41');
    fireEvent.change(field('Width (%)'), { target: { value: '30' } });
    fireEvent.blur(field('Width (%)'));
    expect(field('Width (%)').value).toBe('30');
    fireEvent.change(field('Width (%)'), { target: { value: '90' } });
    fireEvent.blur(field('Width (%)'));
    expect(field('Width (%)').value).toBe('59');
  });

  it('resizes a text by its corner: the words scale, and Undo takes it back', async () => {
    setup();
    await add('Text');
    type Placed = { rect: { x: number; y: number; width: number; height: number }; style: { fontScale?: number } };
    const before = (await layoutJson()).template.components[0] as unknown as Placed;
    // jsdom gives the preview no size, so a pointer's client position is read as a share of the frame.
    const preview = screen.getByTestId('canvas-preview');
    const corner = { clientX: before.rect.x + before.rect.width, clientY: before.rect.y + before.rect.height };
    fireEvent.pointerDown(preview, { button: 0, pointerId: 1, ...corner });
    fireEvent.pointerMove(preview, { pointerId: 1, clientX: corner.clientX + 0.1, clientY: corner.clientY + 0.1 });
    fireEvent.pointerUp(preview, { pointerId: 1 });
    const after = (await layoutJson()).template.components[0] as unknown as Placed;
    expect(after.style.fontScale).toBeGreaterThan(before.style.fontScale ?? 1);
    expect(after.rect.width).toBeGreaterThan(before.rect.width);
    expect(after.rect.height).toBeGreaterThan(before.rect.height);
    expect(Number(field('Text size (%)').value)).toBe(Math.round(after.style.fontScale! * 100));

    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    expect((await layoutJson()).template.components[0]).toMatchObject({ style: { fontScale: before.style.fontScale }, rect: before.rect });
  });

  it('removes an element from its row in the list, keeping the selection on another', async () => {
    setup();
    await add('Speed');
    await add('Rounded rectangle');
    expect(names()).toEqual(['Speed', 'Rounded rectangle']);

    await userEvent.click(within(elements()!).getByRole('button', { name: 'Remove Speed' }));
    expect(names()).toEqual(['Rounded rectangle']);
    expect(within(elements()!).getByRole('button', { name: 'Rounded rectangle' })).toHaveAttribute('aria-pressed', 'true');

    // One step, so one Undo puts it back.
    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    expect(names()).toEqual(['Speed', 'Rounded rectangle']);
  });

  it('orders layers, duplicates and deletes', async () => {
    setup();
    await add('Speed');
    await add('Rounded rectangle');
    expect(names()).toEqual(['Speed', 'Rounded rectangle']);
    await userEvent.click(within(editor()).getByRole('button', { name: 'To the back' }));
    expect(names()).toEqual(['Rounded rectangle', 'Speed']);
    await userEvent.click(within(editor()).getByRole('button', { name: 'Duplicate' }));
    expect(names()).toEqual(['Rounded rectangle', 'Speed', 'Rounded rectangle']);
    await userEvent.click(within(editor()).getByRole('button', { name: 'Delete' }));
    expect(names()).toEqual(['Rounded rectangle', 'Speed']);
    expect(within(region()).queryByRole('group', { name: /^Selected:/ })).not.toBeInTheDocument();
  });

  it('moves a shape with the figures it holds', async () => {
    setup();
    await add('Rounded rectangle');
    await add('Speed');
    await userEvent.selectOptions(field('Held by'), 'shape-1');
    await userEvent.click(within(elements()!).getByRole('button', { name: 'Rounded rectangle' }));
    fireEvent.change(field('From the left (%)'), { target: { value: '30' } });
    fireEvent.change(field('From the top (%)'), { target: { value: '20' } });
    const json = await layoutJson();
    const [card, speed] = json.template.components as { rect: { x: number; y: number } }[];
    expect([card!.rect.x, card!.rect.y]).toEqual([0.3, 0.2]);
    expect([speed!.rect.x, speed!.rect.y]).toEqual([0.3, 0.2]);
  });

  it('takes back a move, and a selection', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(editor()).getByRole('button', { name: 'Snap to bottom right' }));
    expect(Number(field('From the left (%)').value)).toBeGreaterThan(50);
    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    expect(field('From the left (%)').value).toBe('4');
    await userEvent.click(within(elements()!).getByRole('button', { name: 'Speed' }));
    expect(within(region()).queryByRole('group', { name: /^Selected:/ })).not.toBeInTheDocument();
    within(region()).getByRole('group', { name: /^Canvas preview/ }).focus();
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(editor()).toHaveAccessibleName('Selected: Speed');
  });

  it('changes resolution by preset or by size, keeps the layout in fractions, and refuses a size it cannot use', async () => {
    setup();
    await add('Speed');
    await userEvent.selectOptions(within(region()).getByLabelText('Size'), '1080x1920');
    expect(within(region()).getByRole('group', { name: /^Canvas preview, 1080 by 1920/ })).toBeInTheDocument();
    expect((await layoutJson()).image).toEqual({ width: 1080, height: 1920 });
    fireEvent.change(within(region()).getByLabelText('Width (px)'), { target: { value: '1081' } });
    expect(within(region()).getByRole('alert')).toHaveTextContent(/even numbers/);
    expect(within(region()).getByRole('button', { name: 'Save layout' })).toBeDisabled();
  });

  it('offers the video’s own size, to even sides, when there is a video', async () => {
    render(<CustomCanvas activity={ride()} media={{ width: 849, height: 480, durationSeconds: 60 }} offsetSeconds={0} units="metric" readerTimeZone="UTC" />);
    await userEvent.selectOptions(within(region()).getByLabelText('Size'), 'video');
    expect(within(region()).getByRole('option', { name: 'Same as the video (850 × 480)' })).toBeInTheDocument();
    expect((within(region()).getByLabelText('Width (px)') as HTMLInputElement).value).toBe('850');
  });

  it('starts from a built-in template’s layout, and can take it back', async () => {
    setup();
    await userEvent.selectOptions(within(region()).getByLabelText('Start from'), 'metric-strip');
    await userEvent.click(within(region()).getByRole('button', { name: 'Use this layout' }));
    expect(names()).toEqual(expect.arrayContaining(['Speed', 'Distance']));
    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    expect(elements()).not.toBeInTheDocument();
  });

  describe('predefined components and smoothing (AV-1016)', () => {
    const cyclist = () => ride((i) => ({ powerWatts: 150 + 2 * i, elevationMeters: 100 + i, cyclingCadenceRpm: 80 }));

    it('groups the registry by sport, and lists one the activity lacks as disabled, with its reason', () => {
      // No elevation: no gradient either, recorded or derived (AV-1019).
      setup(ride((i) => ({ powerWatts: 150 + 2 * i, cyclingCadenceRpm: 80 })));
      const add = within(region()).getByLabelText('Add');
      const group = (name: string) => within(add).getByRole('group', { name });
      expect(within(group('Cycling')).getByRole('option', { name: 'Power, 3 s average' })).toBeEnabled();
      expect(within(group('Cycling')).getByRole('option', { name: 'Gradient indicator (Cycling) (not in this activity)' })).toBeDisabled();
      expect(within(group('Running')).getByRole('option', { name: 'Running cadence (Running) (not in this activity)' })).toBeDisabled();
      expect(within(group('Any sport')).getByRole('option', { name: 'Progress bar (Any sport)' })).toBeEnabled();
      expect(within(region()).getByRole('list', { name: 'Not in this activity' })).toHaveTextContent('Gradient indicator (Cycling): This activity has no gradient');
    });

    it('adds a predefined entry as an ordinary component, with its smoothing, saved in the layout', async () => {
      setup(cyclist());
      await add('Power, 3 s average');
      expect(names()).toEqual(['Power 3s']);
      expect(editor()).toHaveAccessibleName('Selected: Power 3s');
      expect(field('Smoothing (s)').value).toBe('3');
      expect((await layoutJson()).template.components[0]).toMatchObject({ type: 'text', source: { kind: 'metric', metric: 'power' }, smoothing: { windowSeconds: 3 }, display: { label: 'Power 3s' } });
    });

    it('changes or turns off the smoothing of a figure, with a hint that 0 turns it off, and hides it for a total', async () => {
      setup(cyclist());
      await add('Power');
      expect(field('Smoothing (s)').value).toBe('0');
      expect(field('Smoothing (s)')).toHaveAccessibleDescription('0 turns it off');
      fireEvent.change(field('Smoothing (s)'), { target: { value: '45' } });
      expect((await layoutJson()).template.components[0]).toMatchObject({ smoothing: { windowSeconds: 30 } });
      fireEvent.change(field('Smoothing (s)'), { target: { value: '0' } });
      expect((await layoutJson()).template.components[0]).not.toHaveProperty('smoothing');
      // A gauge can be smoothed; a total so far cannot.
      await add('Speed gauge');
      expect(field('Smoothing (s)')).toBeInTheDocument();
      await add('Distance');
      expect(within(editor()).queryByLabelText('Smoothing (s)')).not.toBeInTheDocument();
      await add('Climb so far');
      expect(within(editor()).queryByLabelText('Smoothing (s)')).not.toBeInTheDocument();
    });

    it('starts from the Cycling or Running layout, built from the activity’s own streams, and takes it back', async () => {
      setup(cyclist());
      await userEvent.selectOptions(within(region()).getByLabelText('Start from'), 'cycling');
      await userEvent.click(within(region()).getByRole('button', { name: 'Use this layout' }));
      // The ride has elevation, so it has a gradient (derived from it, AV-1019); the profile closes the row.
      expect(names()).toEqual(['Speed', 'Power 3s', 'Cadence', 'Gradient indicator', 'Elevation profile']);
      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      expect(elements()).not.toBeInTheDocument();
      await userEvent.selectOptions(within(region()).getByLabelText('Start from'), 'running');
      await userEvent.click(within(region()).getByRole('button', { name: 'Use this layout' }));
      // No heart rate or running cadence in this ride: the rest close up.
      expect(names()).toEqual(['Pace', 'Distance', 'Elevation profile']);
    });
  });

  it('styles a shape: fill and border, their transparency, width and corner', async () => {
    setup();
    await add('Rounded rectangle');
    fireEvent.change(field('Fill colour'), { target: { value: '#ff0000' } });
    fireEvent.change(field('Fill opacity (%)'), { target: { value: '60' } });
    fireEvent.change(field('Border colour'), { target: { value: '#00ff00' } });
    fireEvent.change(field('Border opacity (%)'), { target: { value: '100' } });
    fireEvent.change(field('Border width (px)'), { target: { value: '10.8' } });
    fireEvent.change(field('Corner radius (px)'), { target: { value: '54' } });
    const shape = (await layoutJson()).template.components[0]!.shape;
    expect(shape).toEqual({ kind: 'roundedRect', fill: '#ff0000', fillOpacity: 0.6, stroke: '#00ff00', strokeOpacity: 1, strokeWidth: 0.01, radius: 0.05 });
  });

  it('sets a figure’s label, units and decimal places', async () => {
    setup();
    await add('Distance');
    await userEvent.type(field('Label'), 'Ridden');
    await userEvent.selectOptions(field('Units'), 'imperial');
    await userEvent.selectOptions(field('Decimal places'), '2');
    expect(names()).toEqual(['Ridden']);
    expect((await layoutJson()).template.components[0]).toMatchObject({ unitMode: 'imperial', display: { label: 'Ridden', decimals: 2 } });
  });

  it('shows the distance so far, or so far of the total, and offers that for distance alone (TD-080)', async () => {
    setup();
    await add('Distance');
    expect(field('Show')).toHaveValue('so-far');
    await userEvent.selectOptions(field('Show'), 'total');
    expect((await layoutJson()).template.components[0]).toMatchObject({ display: { ofTotal: true } });
    await userEvent.selectOptions(field('Show'), 'so-far');
    expect((await layoutJson()).template.components[0]).not.toMatchObject({ display: { ofTotal: true } });
    await add('Speed');
    expect(screen.queryByLabelText('Show')).not.toBeInTheDocument();
  });

  it('shows the lowest or the highest elevation so far, or so far of the whole activity’s, and a stopwatch and a clock have their own settings (AV-1025)', async () => {
    setup(ride((i) => ({ elevationMeters: 100 + (i % 20) })));
    await add('Highest elevation so far');
    expect(field('Show')).toHaveValue('so-far');
    await userEvent.selectOptions(field('Show'), 'total');
    expect((await layoutJson()).template.components[0]).toMatchObject({ source: { metric: 'elevationHighest' }, display: { ofTotal: true } });
    await userEvent.selectOptions(field('Show'), 'so-far');
    expect((await layoutJson()).template.components[0]).not.toMatchObject({ display: { ofTotal: true } });
    // The decimals are offered for it, as for a plain elevation; none of the others' settings are.
    expect(screen.queryByLabelText('Starts at (into the activity)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Time zone')).not.toBeInTheDocument();
  });

  it('sets a stopwatch’s start as m:ss or h:mm:ss, empty for the default, and says what a value it cannot read is (AV-1025)', async () => {
    setup();
    await add('Stopwatch');
    const start = () => field('Starts at (into the activity)');
    expect(start()).toHaveValue('');
    expect(start()).toHaveAttribute('placeholder', 'Start of the cut');
    await userEvent.type(start(), '1:05');
    expect((await layoutJson()).template.components[0]).toMatchObject({ source: { metric: 'stopwatch' }, stopwatch: { startSeconds: 65 } });
    await userEvent.clear(start());
    await userEvent.type(start(), '1:02:03');
    expect((await layoutJson()).template.components[0]).toMatchObject({ stopwatch: { startSeconds: 3723 } });
    // Typing what is not a time is marked and keeps the last value that read (1:07, on the way to 1:75); leaving the field shows where it really is.
    await userEvent.clear(start());
    await userEvent.type(start(), '1:75');
    expect(start()).toHaveAttribute('aria-invalid', 'true');
    expect((await layoutJson()).template.components[0]).toMatchObject({ stopwatch: { startSeconds: 67 } });
    await userEvent.tab();
    expect(start()).toHaveValue('1:07');
    await userEvent.clear(start());
    await userEvent.type(start(), '2:00');
    await userEvent.tab();
    expect(start()).toHaveValue('2:00');
    await userEvent.clear(start());
    expect((await layoutJson()).template.components[0]).not.toHaveProperty('stopwatch');
  });

  it('sets a clock’s time zone, offset, hours, seconds and date, and each is a field a keyboard reaches (AV-1025)', async () => {
    setup();
    await add('Clock');
    expect(field('Time zone')).toHaveValue('reader');
    expect(screen.queryByLabelText('Offset from UTC (hours:minutes)')).not.toBeInTheDocument();
    expect(field('12-hour clock')).not.toBeChecked();
    expect(field('Show the seconds')).toBeChecked();
    expect(field('Show the date')).not.toBeChecked();
    expect((await layoutJson()).template.components[0]).not.toHaveProperty('clock');

    await userEvent.selectOptions(field('Time zone'), 'offset');
    expect(field('Offset from UTC (hours:minutes)')).toHaveValue('0:00');
    await userEvent.clear(field('Offset from UTC (hours:minutes)'));
    await userEvent.type(field('Offset from UTC (hours:minutes)'), '+5:30');
    await userEvent.click(field('12-hour clock'));
    await userEvent.click(field('Show the seconds'));
    await userEvent.click(field('Show the date'));
    expect((await layoutJson()).template.components[0]).toMatchObject({ source: { metric: 'clock' }, clock: { zone: 'offset', offsetMinutes: 330, hour12: true, seconds: false, date: true } });
    // Another zone takes the offset with it.
    await userEvent.selectOptions(field('Time zone'), 'utc');
    expect(screen.queryByLabelText('Offset from UTC (hours:minutes)')).not.toBeInTheDocument();
    expect((await layoutJson()).template.components[0]).toMatchObject({ clock: { zone: 'utc' } });
    expect((await layoutJson()).template.components[0]!.clock).not.toHaveProperty('offsetMinutes');
    // A clock's text is never smoothed, and has no decimals.
    expect(screen.queryByLabelText('Smoothing (s)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Decimal places')).not.toBeInTheDocument();
  });

  describe('a figure’s label and value, styled apart (AV-1015, TD-083)', () => {
    type Saved = { rect: { x: number; y: number; width: number; height: number }; style: { textColor?: string; fontScale?: number; backgroundOpacity?: number }; figure?: Record<string, unknown> };
    const saved0 = async () => (await layoutJson()).template.components[0] as unknown as Saved;
    const pickColour = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
    const type = (label: string, value: string) => {
      fireEvent.change(field(label), { target: { value } });
      fireEvent.blur(field(label));
    };

    it('offers a switch, two sizes, two colours, spacing, alignment and a halo, and no single text size or colour', async () => {
      setup();
      await add('Speed');
      expect(field('Show the label')).toBeChecked();
      for (const label of ['Label size (%)', 'Value size (%)', 'Spacing (% of width)', 'Halo (%)', 'Label colour', 'Value colour', 'Halo colour']) expect(field(label)).toBeInTheDocument();
      expect(field('Alignment')).toHaveValue('left');
      expect(within(editor()).queryByLabelText('Text size (%)')).not.toBeInTheDocument();
      expect(within(editor()).queryByLabelText('Text colour')).not.toBeInTheDocument();
      // A gauge has them too; the still image's texts keep the one size and the one colour.
      await add('Speed gauge');
      expect(field('Label size (%)')).toBeInTheDocument();
      await add('Text');
      expect(field('Text size (%)')).toBeInTheDocument();
      expect(field('Text colour')).toBeInTheDocument();
      expect(within(editor()).queryByLabelText('Label size (%)')).not.toBeInTheDocument();
    });

    it('saves nothing of its own for a figure left alone, and shows today’s values', async () => {
      setup();
      await add('Speed');
      expect(field('Label size (%)').value).toBe('100');
      expect(field('Value size (%)').value).toBe('100');
      expect(field('Halo (%)').value).toBe('80');
      expect(field('Halo colour')).toHaveValue('#000000');
      expect(field('Label colour')).toHaveValue('#ffffff');
      expect(Number(field('Spacing (% of width)').value)).toBeCloseTo(0.2, 5);
      expect(await saved0()).not.toHaveProperty('figure');
    });

    it('sets the value colour as the text colour, and the label colour apart, shown as the text colour until it is set', async () => {
      setup();
      await add('Speed');
      pickColour('Value colour', '#00ff00');
      expect(field('Label colour')).toHaveValue('#00ff00');
      pickColour('Label colour', '#ff0000');
      expect(await saved0()).toMatchObject({ style: { textColor: '#00ff00' }, figure: { labelColor: '#ff0000' } });
      pickColour('Value colour', '#0000ff');
      expect(field('Label colour')).toHaveValue('#ff0000');
    });

    it('sizes each line as a share of the figure’s text size, and a layout saved at 150 % reads 150 % for both', async () => {
      setup();
      await add('Speed');
      type('Label size (%)', '200');
      type('Value size (%)', '50');
      expect(await saved0()).toMatchObject({ figure: { labelScale: 2, valueScale: 0.5 } });
      type('Label size (%)', '100');
      expect((await saved0()).figure).toEqual({ valueScale: 0.5 });
      type('Value size (%)', '100');
      expect(await saved0()).not.toHaveProperty('figure');

    });

    it('reads a layout saved at a text size of 150 % as 150 % for both lines, and writes sizes against it', async () => {
      setup();
      await add('Speed');
      const layout = await layoutJson();
      (layout.template.components[0] as { style: object }).style = { fontScale: 1.5 };
      const file = new File([JSON.stringify({ kind: 'opentrack-overlay-layout', version: 1, ...layout })], 'older.json', { type: 'application/json' });
      fireEvent.change(screen.getByTestId('canvas-layout-input'), { target: { files: [file] } });
      await userEvent.click(await within(region()).findByRole('button', { name: 'Speed' }));
      expect(field('Label size (%)').value).toBe('150');
      expect(field('Value size (%)').value).toBe('150');
      type('Label size (%)', '300');
      expect(await saved0()).toMatchObject({ style: { fontScale: 1.5 }, figure: { labelScale: 2 } });
    });

    it('sets the spacing in frame widths with one decimal, and the alignment', async () => {
      setup();
      await add('Speed');
      type('Spacing (% of width)', '1.5');
      expect(field('Spacing (% of width)').value).toBe('1.5');
      await userEvent.selectOptions(field('Alignment'), 'center');
      expect(await saved0()).toMatchObject({ figure: { gap: 0.015, align: 'center' } });
      await userEvent.selectOptions(field('Alignment'), 'left');
      expect((await saved0()).figure).toEqual({ gap: 0.015 });
      type('Spacing (% of width)', '90');
      expect((await saved0()).figure).toMatchObject({ gap: 0.2 });
    });

    it('hides the label with a switch and keeps its text, so switching it back on restores it', async () => {
      setup();
      await add('Speed');
      await userEvent.type(field('Label'), 'Pace');
      await userEvent.click(field('Show the label'));
      expect(field('Show the label')).not.toBeChecked();
      expect(await saved0()).toMatchObject({ figure: { showLabel: false }, display: { label: 'Pace' } });
      expect(field('Label')).toHaveValue('Pace');
      await userEvent.click(field('Show the label'));
      expect(await saved0()).not.toHaveProperty('figure');
      expect(await saved0()).toMatchObject({ display: { label: 'Pace' } });
    });

    it('sets the halo’s colour and opacity, at 0 % meaning none, and says when the background hides it', async () => {
      setup();
      await add('Speed');
      type('Background (%)', '0');
      expect(within(editor()).queryByText(/halo is drawn under the text when the background is under 30/)).not.toBeInTheDocument();
      pickColour('Halo colour', '#336699');
      expect((await saved0()).figure).toEqual({ halo: { color: '#336699', opacity: 0.8 } });
      type('Halo (%)', '0');
      expect((await saved0()).figure).toEqual({ halo: { color: '#336699', opacity: 0 } });
      type('Background (%)', '50');
      expect(within(editor()).getByText(/halo is drawn under the text when the background is under 30/)).toBeInTheDocument();
    });

    it('grows the box to hold the text when a size, the spacing, the label or its text changes, and Undo takes it back in one step', async () => {
      setup();
      await add('Speed');
      type('Width (%)', '5');
      type('Height (%)', '3');
      const before = await saved0();
      type('Value size (%)', '400');
      const grown = await saved0();
      expect(grown.rect.x).toBe(before.rect.x);
      expect(grown.rect.y).toBe(before.rect.y);
      expect(grown.rect.width).toBeGreaterThan(before.rect.width);
      expect(grown.rect.height).toBeGreaterThan(before.rect.height);
      expect(field('Width (%)').value).toBe(String(Math.round(grown.rect.width * 10_000) / 100));

      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      expect((await saved0()).rect).toEqual(before.rect);
      expect((await saved0()).figure).toBeUndefined();

      // The label's text, and the units, grow it too; a colour does not.
      await userEvent.type(field('Label'), 'A very long label for a speed figure');
      expect((await saved0()).rect.width).toBeGreaterThan(before.rect.width);
    });

    it('grows the shape that holds the figure with it, in one step that one Undo takes back (AV-1020)', async () => {
      setup();
      await add('Rounded rectangle');
      await add('Speed');
      await userEvent.selectOptions(field('Held by'), 'shape-1');
      type('Width (%)', '5');
      type('Height (%)', '3');
      const before = (await layoutJson()).template.components as unknown as Saved[];
      type('Value size (%)', '400');
      const grown = (await layoutJson()).template.components as unknown as Saved[];
      expect(grown[1]!.rect.width).toBeGreaterThan(before[1]!.rect.width);
      expect(grown[0]!.rect.width).toBeGreaterThan(before[0]!.rect.width);
      expect(grown[0]!.rect.x).toBe(before[0]!.rect.x);
      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      const undone = (await layoutJson()).template.components as unknown as Saved[];
      expect(undone.map((entry) => entry.rect)).toEqual(before.map((entry) => entry.rect));
    });

    it('never shrinks the box, and grows no further than the frame’s edge', async () => {
      setup();
      await add('Speed');
      type('Width (%)', '9');
      type('Height (%)', '9');
      type('From the left (%)', '90');
      type('From the top (%)', '90');
      type('Value size (%)', '1000');
      const grown = await saved0();
      expect(grown.rect.x + grown.rect.width).toBeLessThanOrEqual(1);
      expect(grown.rect.y + grown.rect.height).toBeLessThanOrEqual(1);
      expect(grown.rect.x).toBeCloseTo(0.9, 6);
      type('Value size (%)', '100');
      expect((await saved0()).rect).toEqual(grown.rect);
    });

    it('leaves a box alone when only a colour or the halo changes', async () => {
      setup();
      await add('Speed');
      type('Width (%)', '2');
      type('Height (%)', '2');
      const before = await saved0();
      pickColour('Label colour', '#ff0000');
      pickColour('Halo colour', '#ff0000');
      type('Halo (%)', '10');
      type('Background (%)', '10');
      expect((await saved0()).rect).toEqual(before.rect);
    });
  });

  it('saves a layout and opens it again', async () => {
    setup();
    await add('Ellipse');
    await add('Text');
    const json = await layoutJson();
    expect(within(region()).getByRole('status', { name: 'Layout file result' })).toHaveTextContent(/nothing of the activity/);
    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    expect(elements()).not.toBeInTheDocument();
    await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'mine.json', { type: 'application/json' }));
    expect(await within(region()).findByText('Opened the layout in mine.json.')).toBeInTheDocument();
    expect(names()).toEqual(['Ellipse', 'Text: Text']);
  });

  it('exports at the canvas’s size without a video, and says a burned-in video needs one', async () => {
    setup();
    await add('Speed');
    expect(within(region()).getByRole('region', { name: 'Export overlay' })).toBeInTheDocument();
    expect(region()).toHaveTextContent('A video with the overlay burned in needs a source video');
    // AV-1012. The export panel offers the transparent video itself, where the browser can record one.
    expect(region()).not.toHaveTextContent(/Transparent WebM is not made by this app yet/);
  });

  describe('dials, charts, the gradient indicator and the compass (AV-1019, TD-087)', { timeout: 20_000 }, () => {
    // Positions, speed, heart rate, power, cadence and elevation: a recorded gradient is not needed, and the heading comes from the positions.
    const athlete = () => ride((i) => ({ speedMetersPerSecond: i / 6, heartRateBpm: 100 + i, powerWatts: 120 + 4 * i, cyclingCadenceRpm: 70 + (i % 9), elevationMeters: 100 + i / 2, distanceMeters: i * 5 }));
    type Saved = Record<string, unknown> & { dial: Record<string, unknown> & { sweep: number }; chart: Record<string, unknown>; gradient: { glyph: boolean; bands: { from: number; color: string }[] } };
    const first = async () => (await layoutJson()).template.components[0] as Saved;

    it('adds each from the Add list, names it by its figure, and offers none a still has', async () => {
      setup(athlete());
      await add('Speed dial');
      await add('Heart rate chart');
      await add('Gradient indicator');
      await add('Compass');
      expect(names()).toEqual(['Speed dial', 'Heart rate chart', 'Gradient indicator', 'Compass']);
      const components = (await layoutJson()).template.components as { type: string }[];
      expect(components.map((component) => component.type)).toEqual(['dial', 'chart', 'gradient', 'compass']);
      // The registry's entries are told apart by their sport.
      const registry = within(region()).getByLabelText('Add');
      for (const name of ['Speedometer', 'Cadence dial', 'Speed against time', 'Heart rate against time', 'Gradient indicator (Cycling)', 'Compass (Any sport)']) {
        expect(within(registry).getByRole('option', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) })).toBeEnabled();
      }
    });

    it('does not offer them in a still, and leaves them out of a layout opened there, with a warning', async () => {
      const activity = athlete();
      const host = { title: 'Figures', intro: 'x', frame: { width: 1280, height: 720 }, timeline: buildOverlayTimeline(activity, { video: { durationSeconds: 60 } }), seconds: 0, onSeek: () => {}, onComponentsChange: () => {}, still: true };
      render(<CustomCanvas activity={activity} offsetSeconds={0} units="metric" readerTimeZone="UTC" host={host} />);
      const figures = within(screen.getByRole('region', { name: 'Figures' }));
      for (const name of ['Speed dial', 'Heart rate chart', 'Gradient indicator', 'Compass']) expect(figures.queryByRole('option', { name })).not.toBeInTheDocument();
      const entry = (type: string) => ({ id: type, type, visible: true, rect: { x: 0, y: 0, width: 0.3, height: 0.2 }, unitMode: 'auto', style: {}, source: { kind: 'metric', metric: 'speed' } });
      const json = { kind: 'opentrack-overlay-layout', version: 1, image: { width: 1280, height: 720 }, template: { version: 2, name: 'x', style: {}, components: ['dial', 'chart', 'gradient', 'compass'].map(entry) } };
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'm.json', { type: 'application/json' }));
      expect(await screen.findByText(/Zones, dials, charts, gradient indicators, compasses and splits were left out/)).toBeInTheDocument();
    });

    it('offers a dial a figure, a range, a sweep, ticks, a pointer and three colours, each named, and saves them', async () => {
      setup(athlete());
      await add('Speed dial');
      expect(editor()).toHaveAccessibleName('Selected: Speed dial');
      const initial = await first();
      // 0 to 10 m/s is 0 to 36 km/h: rounded in km/h, to 40, and stored in m/s (AV-1020).
      expect(initial).toMatchObject({ type: 'dial', range: { min: 0, max: expect.closeTo(40 / 3.6, 6) }, dial: { sweep: 240, minorTicks: 4, pointer: 'needle' } });

      await userEvent.selectOptions(field('Figure') as unknown as HTMLElement, 'metric:heartRate');
      expect(await first()).toMatchObject({ source: { metric: 'heartRate' }, range: { min: 100, max: 160 } });
      fireEvent.change(field('Range starts at (bpm)'), { target: { value: '60' } });
      fireEvent.change(field('Range ends at (bpm)'), { target: { value: '200' } });
      // A start at or over the end is kept as typed and not used.
      fireEvent.change(field('Range starts at (bpm)'), { target: { value: '300' } });
      expect(await first()).toMatchObject({ range: { min: 60, max: 200 } });
      expect(field('Range starts at (bpm)').value).toBe('300');
      fireEvent.change(field('Range starts at (bpm)'), { target: { value: '80' } });
      await userEvent.click(within(editor()).getByRole('button', { name: 'Use this activity’s range' }));
      expect(await first()).toMatchObject({ range: { min: 100, max: 160 } });

      fireEvent.change(field('Sweep (degrees)'), { target: { value: '270' } });
      fireEvent.change(field('Major tick every (bpm)'), { target: { value: '20' } });
      fireEvent.change(field('Minor ticks between major ones'), { target: { value: '1' } });
      await userEvent.selectOptions(within(editor()).getByLabelText('Pointer'), 'marker');
      fireEvent.change(field('Track colour'), { target: { value: '#010203' } });
      fireEvent.change(field('Filled part colour'), { target: { value: '#040506' } });
      fireEvent.change(field('Needle colour'), { target: { value: '#070809' } });
      fireEvent.change(field('Smoothing (s)'), { target: { value: '3' } });
      expect(await first()).toMatchObject({
        dial: { sweep: 270, majorStep: 20, minorTicks: 1, pointer: 'marker', trackColor: '#010203', fillColor: '#040506', needleColor: '#070809' },
        smoothing: { windowSeconds: 3 },
      });
      fireEvent.change(field('Major tick every (bpm)'), { target: { value: '0' } });
      expect((await first()).dial).not.toHaveProperty('majorStep');
      // The sweep stays inside its limits.
      fireEvent.change(field('Sweep (degrees)'), { target: { value: '500' } });
      expect((await first()).dial.sweep).toBe(300);
      fireEvent.change(field('Sweep (degrees)'), { target: { value: '20' } });
      expect((await first()).dial.sweep).toBe(180);
    });

    it('types a speed dial’s range and step in km/h or mph and stores them in m/s, so units move the numbers and not the needle (AV-1020)', async () => {
      setup(athlete());
      await add('Speed dial');
      expect(field('Range starts at (km/h)').value).toBe('0');
      expect(field('Range ends at (km/h)').value).toBe('40');
      fireEvent.change(field('Range ends at (km/h)'), { target: { value: '36' } });
      fireEvent.change(field('Major tick every (km/h)'), { target: { value: '12' } });
      let saved = await first();
      expect((saved.range as { max: number }).max).toBeCloseTo(10, 9);
      expect(saved.dial.majorStep as number).toBeCloseTo(12 / 3.6, 9);
      // The same stored range, said in mph (leaving the fields, as choosing the units does).
      fireEvent.blur(field('Range ends at (km/h)'));
      fireEvent.blur(field('Major tick every (km/h)'));
      await userEvent.selectOptions(field('Units') as unknown as HTMLElement, 'imperial');
      expect(field('Range ends at (mph)').value).toBe('22.369');
      expect(field('Major tick every (mph)').value).toBe('7.456');
      saved = await first();
      expect(saved.range).toEqual({ min: 0, max: expect.closeTo(10, 9) });
      expect(saved.dial.majorStep as number).toBeCloseTo(12 / 3.6, 9);
      // A range found from the activity is rounded in mph: 0 to 10 m/s is 22.4 mph, so 25.
      await userEvent.click(within(editor()).getByRole('button', { name: 'Use this activity’s range' }));
      expect(field('Range ends at (mph)').value).toBe('25');
      expect(((await first()).range as { max: number }).max).toBeCloseTo(25 * 1609.344 / 3600, 6);
      // A start at or over the end is kept as typed and not used.
      fireEvent.change(field('Range starts at (mph)'), { target: { value: '30' } });
      expect(((await first()).range as { min: number }).min).toBe(0);
    });

    it('types a pace dial’s range as m:ss, or as minutes, and shows it as m:ss (AV-1020)', async () => {
      setup(athlete());
      await add('Pace dial');
      const start = () => field('Range starts at (min/km)');
      fireEvent.change(start(), { target: { value: '3:30' } });
      expect(((await first()).range as { min: number }).min).toBe(210);
      fireEvent.change(start(), { target: { value: '4.5' } });
      expect(((await first()).range as { min: number }).min).toBe(270);
      // Half typed, it is left as typed and not used; left, it shows where it went.
      fireEvent.change(start(), { target: { value: '5:' } });
      expect(start().value).toBe('5:');
      expect(((await first()).range as { min: number }).min).toBe(270);
      fireEvent.blur(start());
      expect(start().value).toBe('4:30');
      fireEvent.change(field('Major tick every (min/km)'), { target: { value: '0:30' } });
      fireEvent.blur(field('Major tick every (min/km)'));
      expect((await first()).dial.majorStep).toBe(30);
      await userEvent.selectOptions(field('Units') as unknown as HTMLElement, 'imperial');
      expect(within(editor()).getByLabelText('Range starts at (min/mi)')).toHaveValue('7:15');
      expect(within(editor()).getByLabelText('Major tick every (min/mi)')).toHaveValue('0:48');
      expect(((await first()).range as { min: number }).min).toBe(270);
    });

    it('lists only the figures the activity has for a dial, and offers the usual text styling', async () => {
      setup(athlete());
      await add('Speed dial');
      const figure = field('Figure') as unknown as HTMLSelectElement;
      expect(within(figure).getByRole('option', { name: 'Running cadence (not in this activity)' })).toBeDisabled();
      expect(within(figure).getByRole('option', { name: 'Power' })).toBeEnabled();
      for (const label of ['Label', 'Show the label', 'Units', 'Smoothing (s)', 'Value colour', 'Label colour', 'Label size (%)', 'Value size (%)', 'Spacing (% of width)', 'Halo colour', 'Halo (%)', 'Accent colour', 'Background (%)']) {
        expect(within(editor()).getByLabelText(label), label).toBeInTheDocument();
      }
      // A dial's text is centred in it: there is no alignment to set.
      expect(within(editor()).queryByLabelText('Alignment')).not.toBeInTheDocument();
    });

    it('types a distance window in feet when the chart is imperial, and stores metres (AV-1020)', async () => {
      setup(athlete());
      await add('Power chart');
      await userEvent.selectOptions(within(editor()).getByLabelText('Along'), 'distance');
      await userEvent.selectOptions(within(editor()).getByLabelText('Shows'), 'window');
      expect(field('Window either side of now (metres)').value).toBe('500');
      await userEvent.selectOptions(field('Units') as unknown as HTMLElement, 'imperial');
      // The same window, in whole feet.
      expect(field('Window either side of now (feet)').value).toBe('1640');
      fireEvent.change(field('Window either side of now (feet)'), { target: { value: '1000' } });
      fireEvent.blur(field('Window either side of now (feet)'));
      expect(((await first()).chart as { window: number }).window).toBeCloseTo(304.8, 9);
      // A new window starts at 1,500 ft, from either axis.
      await userEvent.selectOptions(within(editor()).getByLabelText('Along'), 'time');
      expect((await first()).chart).toMatchObject({ window: 30 });
      expect(within(editor()).getByLabelText('Window either side of now (seconds)')).toHaveValue(30);
      await userEvent.selectOptions(within(editor()).getByLabelText('Along'), 'distance');
      expect(((await first()).chart as { window: number }).window).toBeCloseTo(457.2, 9);
      expect(field('Window either side of now (feet)').value).toBe('1500');
      await userEvent.selectOptions(within(editor()).getByLabelText('Shows'), 'whole');
      await userEvent.selectOptions(within(editor()).getByLabelText('Shows'), 'window');
      expect(((await first()).chart as { window: number }).window).toBeCloseTo(457.2, 9);
      await userEvent.selectOptions(field('Units') as unknown as HTMLElement, 'metric');
      expect(field('Window either side of now (metres)').value).toBe('457.2');
    });

    it('sets a chart’s figure, axis, window, colours and labels, and keeps a window’s unit in step with the axis', async () => {
      setup(athlete());
      await add('Heart rate chart');
      expect(await first()).toMatchObject({ type: 'chart', chart: { axis: 'time', labels: true } });
      expect((await first()).chart).not.toHaveProperty('window');
      await userEvent.selectOptions(field('Figure') as unknown as HTMLElement, 'metric:power');
      await userEvent.selectOptions(within(editor()).getByLabelText('Along'), 'distance');
      await userEvent.selectOptions(within(editor()).getByLabelText('Shows'), 'window');
      expect(field('Window either side of now (metres)').value).toBe('500');
      fireEvent.change(field('Window either side of now (metres)'), { target: { value: '250' } });
      fireEvent.change(field('Line colour'), { target: { value: '#112233' } });
      fireEvent.change(field('Fill colour'), { target: { value: '#445566' } });
      fireEvent.change(field('Fill opacity (%)'), { target: { value: '60' } });
      await userEvent.click(within(editor()).getByLabelText('Axis labels'));
      expect(await first()).toMatchObject({ source: { metric: 'power' }, chart: { axis: 'distance', window: 250, lineColor: '#112233', fillColor: '#445566', fillOpacity: 0.6, labels: false } });
      await userEvent.selectOptions(within(editor()).getByLabelText('Along'), 'time');
      expect((await first()).chart).toMatchObject({ axis: 'time', window: 30 });
      expect(within(editor()).getByLabelText('Window either side of now (seconds)')).toBeInTheDocument();
      await userEvent.selectOptions(within(editor()).getByLabelText('Shows'), 'whole');
      expect((await first()).chart).not.toHaveProperty('window');
      expect(within(editor()).queryByLabelText(/Window either side of now/)).not.toBeInTheDocument();
      // No smoothing and no alignment for a chart.
      expect(within(editor()).queryByLabelText('Smoothing (s)')).not.toBeInTheDocument();
      expect(within(editor()).queryByLabelText('Alignment')).not.toBeInTheDocument();
    });

    it('offers a distance axis only where the activity has a distance', async () => {
      setup(ride((i) => ({ heartRateBpm: 100 + i, lat: undefined, lon: undefined })));
      await add('Heart rate chart');
      expect(within(within(editor()).getByLabelText('Along')).getByRole('option', { name: /Distance/ })).toBeDisabled();
    });

    it('edits the gradient bands: where each starts and its colour, adding, removing and resetting, and the glyph', async () => {
      setup(athlete());
      await add('Gradient indicator');
      expect(await first()).toMatchObject({ type: 'gradient', source: { metric: 'grade' }, smoothing: { windowSeconds: 5 }, gradient: { glyph: true } });
      expect(within(editor()).getByRole('group', { name: 'Colour bands' })).toBeInTheDocument();
      expect(within(editor()).queryByLabelText('Band 1 starts at (%)')).not.toBeInTheDocument();
      expect(field('Band 2 starts at (%)').value).toBe('-1');
      fireEvent.change(field('Band 3 starts at (%)'), { target: { value: '4' } });
      fireEvent.change(field('Band 4 colour'), { target: { value: '#123456' } });
      fireEvent.change(field('Band 1 colour'), { target: { value: '#654321' } });
      let bands = (await first()).gradient.bands as { from: number; color: string }[];
      expect(bands[2]).toMatchObject({ from: 4 });
      expect(bands[3]).toMatchObject({ color: '#123456' });
      expect(bands[0]).toMatchObject({ from: -100, color: '#654321' });
      // A start typed outside its neighbours is kept between them.
      fireEvent.change(field('Band 3 starts at (%)'), { target: { value: '50' } });
      bands = (await first()).gradient.bands;
      expect(bands[2]!.from).toBeLessThan(bands[3]!.from);
      await userEvent.click(within(editor()).getByRole('button', { name: 'Add a band' }));
      expect(field('Band 7 starts at (%)').value).toBe('15');
      for (let i = 0; i < 5; i += 1) await userEvent.click(within(editor()).getByRole('button', { name: 'Add a band' }));
      expect(within(editor()).getByRole('button', { name: 'Add a band' })).toBeDisabled();
      for (let i = 0; i < 8; i += 1) await userEvent.click(within(editor()).getByRole('button', { name: 'Remove the last band' }));
      expect(within(editor()).getByRole('button', { name: 'Remove the last band' })).toBeDisabled();
      expect((await first()).gradient.bands).toHaveLength(2);
      await userEvent.click(within(editor()).getByLabelText('Show the up or down glyph'));
      await userEvent.click(within(editor()).getByRole('button', { name: 'Reset the bands' }));
      expect(await first()).toMatchObject({ gradient: { glyph: false } });
      expect((await first()).gradient.bands).toHaveLength(6);
      fireEvent.change(field('Smoothing (s)'), { target: { value: '8' } });
      expect(await first()).toMatchObject({ smoothing: { windowSeconds: 8 } });
    });

    it('sets the compass’ style, labels and colours, and its smoothing', async () => {
      setup(athlete());
      await add('Compass');
      expect(await first()).toMatchObject({ type: 'compass', source: { metric: 'heading' }, smoothing: { windowSeconds: 3 }, compass: { style: 'rose', labels: true } });
      await userEvent.selectOptions(within(editor()).getByLabelText('Style'), 'needle');
      await userEvent.click(within(editor()).getByLabelText('Label the cardinal points'));
      fireEvent.change(field('Rose colour'), { target: { value: '#0a0b0c' } });
      fireEvent.change(field('Needle colour'), { target: { value: '#0d0e0f' } });
      fireEvent.change(field('Smoothing (s)'), { target: { value: '0' } });
      const saved = await first();
      expect(saved).toMatchObject({ compass: { style: 'needle', labels: false, roseColor: '#0a0b0c', needleColor: '#0d0e0f' } });
      expect(saved).not.toHaveProperty('smoothing');
      // The heading is written as degrees and a letter whatever the decimals: there is none to choose.
      expect(within(editor()).queryByLabelText('Decimal places')).not.toBeInTheDocument();
    });

    it('gives every control a name, and groups the bands', async () => {
      setup(athlete());
      for (const label of ['Speed dial', 'Heart rate chart', 'Gradient indicator', 'Compass']) {
        await add(label);
        for (const role of ['textbox', 'spinbutton', 'combobox', 'checkbox'] as const) {
          for (const control of within(editor()).queryAllByRole(role)) expect(control, `${label} ${role}`).toHaveAccessibleName();
        }
        for (const control of Array.from(editor().querySelectorAll('input[type="color"]'))) expect(control, label).toHaveAccessibleName();
        for (const button of within(editor()).getAllByRole('button')) expect(button).toHaveAccessibleName();
      }
    });

    it('opens a layout saved with them, and saves it again the same', async () => {
      setup(athlete());
      await add('Speed dial');
      await add('Heart rate chart');
      await add('Gradient indicator');
      await add('Compass');
      const saved = await layoutJson();
      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify({ kind: 'opentrack-overlay-layout', version: 1, ...saved })], 'm.json', { type: 'application/json' }));
      expect(await within(region()).findByText('Opened the layout in m.json.')).toBeInTheDocument();
      expect(names()).toEqual(['Speed dial', 'Heart rate chart', 'Gradient indicator', 'Compass']);
      expect((await layoutJson()).template.components).toEqual(saved.template.components);
    });
  });

  describe('splits (AV-1021, TD-090)', { timeout: 20_000 }, () => {
    // 5 m/s for a minute, with a lap every 20 s: three laps, 300 m.
    const withLaps = () => ({ ...ride((i) => ({ distanceMeters: i * 5 })), laps: [0, 20, 40].map((start, index) => ({ index, startTime: new Date(T0 + start * 1000) })) });
    type Saved = Record<string, unknown> & { rect: { x: number; y: number; width: number; height: number }; splits: Record<string, unknown>; unitMode: string };
    const first = async () => (await layoutJson()).template.components[0] as Saved;

    it('adds splits from the Add list, named Splits, with the file’s laps by default, and the registry’s own by sport', async () => {
      setup(withLaps());
      await add('Splits');
      expect(names()).toEqual(['Splits']);
      expect(editor()).toHaveAccessibleName('Selected: Splits');
      expect(await first()).toMatchObject({ type: 'splits', splits: { source: 'laps', time: 'moving', showLast: true, list: 0, fasterColor: '#4ade80', slowerColor: '#f87171' } });
      const registry = within(region()).getByLabelText('Add');
      expect(within(registry).getByRole('option', { name: 'Splits (Running)' })).toBeEnabled();
      expect(within(registry).getByRole('option', { name: 'Splits (Cycling)' })).toBeEnabled();
      await add('Splits (Running)');
      expect((await layoutJson()).template.components[1]).toMatchObject({ type: 'splits', splits: { rate: 'pace' } });
    });

    it('offers laps and distance, says when the laps cannot be used and the distance is read instead', async () => {
      setup(ride((i) => ({ distanceMeters: i * 5 })));
      await add('Splits');
      expect(within(editor()).getByRole('option', { name: /The file’s laps \(not usable here\)/ })).toBeInTheDocument();
      expect(within(editor()).getByText('This activity’s laps cannot be used, so it is split by distance.')).toBeInTheDocument();
      expect(within(editor()).getByText('The file has no laps to use: it needs two or more, each with a start time.')).toBeInTheDocument();
      // The distance is then the one that counts, and it can be set.
      expect(field('Split every (kilometres)').value).toBe('1');
    });

    it('chooses between the laps and a distance, and sets the distance in kilometres or miles, stored in metres', async () => {
      setup(withLaps());
      await add('Splits');
      expect(within(editor()).queryByLabelText('Split every (kilometres)')).not.toBeInTheDocument();
      await userEvent.selectOptions(field('Splits from') as unknown as HTMLElement, 'distance');
      expect(await first()).toMatchObject({ splits: { source: 'distance' } });
      expect(field('Split every (kilometres)').value).toBe('1');
      fireEvent.change(field('Split every (kilometres)'), { target: { value: '2.5' } });
      expect((await first()).splits.every).toBe(2500);
      // Under the least is kept as typed and not used; over the most is the most.
      fireEvent.change(field('Split every (kilometres)'), { target: { value: '0.05' } });
      expect((await first()).splits.every).toBe(2500);
      expect(field('Split every (kilometres)').value).toBe('0.05');
      fireEvent.change(field('Split every (kilometres)'), { target: { value: '500' } });
      expect((await first()).splits.every).toBe(100_000);
      // One is the default, which follows the units, so nothing is stored.
      fireEvent.change(field('Split every (kilometres)'), { target: { value: '1' } });
      expect((await first()).splits).not.toHaveProperty('every');
      // In miles, the unit is the reader's choice and the number is typed in it.
      await userEvent.selectOptions(field('Units') as unknown as HTMLElement, 'imperial');
      expect(field('Split every (miles)').value).toBe('1');
      fireEvent.change(field('Split every (miles)'), { target: { value: '2' } });
      expect((await first()).splits.every).toBeCloseTo(3218.688, 6);
      expect(field('Split every (miles)').value).toBe('2');
    });

    it('sets the clock, the pace or speed, the colours, the last split and the list, and saves them', async () => {
      setup(withLaps());
      await add('Splits');
      await userEvent.selectOptions(field('Time counted') as unknown as HTMLElement, 'elapsed');
      await userEvent.selectOptions(field('Pace or speed') as unknown as HTMLElement, 'speed');
      fireEvent.change(field('Faster colour'), { target: { value: '#010203' } });
      fireEvent.change(field('Slower colour'), { target: { value: '#040506' } });
      expect(await first()).toMatchObject({ splits: { time: 'elapsed', rate: 'speed', fasterColor: '#010203', slowerColor: '#040506' } });
      // The sport's own choice is the default again, and nothing is stored for it.
      await userEvent.selectOptions(field('Pace or speed') as unknown as HTMLElement, 'auto');
      expect((await first()).splits).not.toHaveProperty('rate');
      await userEvent.selectOptions(field('Pace or speed') as unknown as HTMLElement, 'none');
      expect((await first()).splits.rate).toBe('none');
    });

    it('makes the box as tall as the lines need when the list or the last split changes, inside the frame', async () => {
      setup(withLaps());
      await add('Splits');
      const start = (await first()).rect;
      fireEvent.change(field('Past splits listed'), { target: { value: '10' } });
      const tall = (await first()).rect;
      expect(tall.height).toBeGreaterThan(start.height);
      expect(tall.y + tall.height).toBeLessThanOrEqual(1);
      expect(tall.x).toBe(start.x);
      expect(tall.width).toBe(start.width);
      expect((await first()).splits.list).toBe(10);
      // Over the most is the most, a fraction a whole number.
      fireEvent.change(field('Past splits listed'), { target: { value: '40' } });
      expect((await first()).splits.list).toBe(10);
      fireEvent.change(field('Past splits listed'), { target: { value: '2.4' } });
      expect((await first()).splits.list).toBe(2);
      await userEvent.click(within(editor()).getByRole('checkbox', { name: /Show the last split/ }));
      const short = await first();
      expect(short.splits.showLast).toBe(false);
      expect(short.rect.height).toBeLessThan(tall.height);
      // Hiding the label, or a bigger label, changes the lines' height too.
      await userEvent.click(within(editor()).getByRole('checkbox', { name: 'Show the label' }));
      expect((await first()).rect.height).toBeLessThan(short.rect.height);
      // Undo takes the whole change back in one step.
      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      expect((await first()).rect.height).toBe(short.rect.height);
    });

    it('offers the usual position, size, label, colours, text sizes and halo, and gives every control a name', async () => {
      setup(withLaps());
      await add('Splits');
      for (const label of ['From the left (%)', 'Width (%)', 'Label', 'Units', 'Value colour', 'Label colour', 'Label size (%)', 'Value size (%)', 'Spacing (% of width)', 'Halo colour', 'Halo (%)']) {
        expect(within(editor()).getByLabelText(label), label).toBeInTheDocument();
      }
      expect(within(editor()).queryByLabelText('Alignment')).not.toBeInTheDocument();
      for (const role of ['textbox', 'spinbutton', 'combobox', 'checkbox'] as const) {
        for (const control of within(editor()).queryAllByRole(role)) expect(control, role).toHaveAccessibleName();
      }
      for (const control of Array.from(editor().querySelectorAll('input[type="color"]'))) expect(control).toHaveAccessibleName();
      for (const button of within(editor()).getAllByRole('button')) expect(button).toHaveAccessibleName();
      fireEvent.change(field('Label'), { target: { value: 'Laps' } });
      expect(names()).toEqual(['Laps']);
    });

    it('says why an activity cannot be split, in the Add list, and does not offer it', () => {
      // Times, but no positions and no recorded distance: nothing to cut by.
      setup(makeActivity(Array.from({ length: 5 }, (_, i) => ({ time: new Date(T0 + i * 1000), heartRateBpm: 100 }))));
      const option = within(region()).getByRole('option', { name: /^Splits \(not in this activity\)/ });
      expect(option).toBeDisabled();
      expect(within(within(region()).getByRole('list', { name: 'Not in this activity' })).getByText(/This activity has no distance to split by\./)).toHaveTextContent(/Splits/);
    });

    it('says the file’s laps have no start times, when that is why', () => {
      const lapsWithoutStarts = { ...makeActivity(Array.from({ length: 5 }, (_, i) => ({ time: new Date(T0 + i * 1000) }))), laps: [{ index: 0 }, { index: 1 }] };
      setup(lapsWithoutStarts);
      expect(within(within(region()).getByRole('list', { name: 'Not in this activity' })).getByText(/The file’s laps have no start times\./)).toHaveTextContent(/Splits/);
    });

    it('is not offered in a still, and is left out of a layout opened there, with a warning', async () => {
      const activity = withLaps();
      const host = { title: 'Figures', intro: 'x', frame: { width: 1280, height: 720 }, timeline: buildOverlayTimeline(activity, { video: { durationSeconds: 60 } }), seconds: 0, onSeek: () => {}, onComponentsChange: () => {}, still: true };
      render(<CustomCanvas activity={activity} offsetSeconds={0} units="metric" readerTimeZone="UTC" host={host} />);
      const figures = within(screen.getByRole('region', { name: 'Figures' }));
      for (const name of ['Splits', 'Splits (Running)', 'Splits (Cycling)']) expect(figures.queryByRole('option', { name })).not.toBeInTheDocument();
      const json = { kind: 'opentrack-overlay-layout', version: 1, image: { width: 1280, height: 720 }, template: { version: 2, name: 'x', style: {}, components: [{ id: 'splits', type: 'splits', visible: true, rect: { x: 0, y: 0, width: 0.3, height: 0.2 }, unitMode: 'auto', style: {}, splits: {} }] } };
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'm.json', { type: 'application/json' }));
      expect(await screen.findByText(/Zones, dials, charts, gradient indicators, compasses and splits were left out/)).toBeInTheDocument();
    });

    it('opens a layout saved with splits, and saves it again the same', async () => {
      setup(withLaps());
      await add('Splits');
      await userEvent.selectOptions(field('Splits from') as unknown as HTMLElement, 'distance');
      fireEvent.change(field('Split every (kilometres)'), { target: { value: '0.5' } });
      fireEvent.change(field('Past splits listed'), { target: { value: '3' } });
      const saved = await layoutJson();
      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify({ kind: 'opentrack-overlay-layout', version: 1, ...saved })], 'm.json', { type: 'application/json' }));
      expect(await within(region()).findByText('Opened the layout in m.json.')).toBeInTheDocument();
      expect(names()).toEqual(['Splits']);
      expect((await layoutJson()).template.components).toEqual(saved.template.components);
      await userEvent.click(within(elements()!).getByRole('button', { name: 'Splits' }));
      expect(field('Split every (kilometres)').value).toBe('0.5');
      expect(field('Past splits listed').value).toBe('3');
    });
  });

  describe('zones (AV-1018, TD-086)', () => {
    const athlete = () => ride((i) => ({ heartRateBpm: 110 + i, powerWatts: 120 + 4 * i, distanceMeters: i * 5 }));
    const fresh = async () => {
      setup(athlete());
      await add('Heart rate zones');
    };
    const saveWithFigures = async () => {
      await userEvent.click(within(region()).getByLabelText('Include my maximum heart rate and FTP'));
      return layoutJson();
    };

    it('adds heart rate zones and power zones with their defaults, and the registry’s own, from the Add list', async () => {
      setup(athlete());
      await add('Heart rate zones');
      await add('Power zones');
      await add('Heart rate zones (Cycling)');
      expect(names()).toEqual(['Heart rate zones', 'Power zones', 'Heart rate zones']);
      const components = (await layoutJson()).template.components as { type: string; zones: { source: string; zones: unknown[] }; smoothing?: unknown }[];
      expect(components.map((component) => [component.type, component.zones.source, component.zones.zones.length, component.smoothing])).toEqual([
        ['zones', 'heartRate', 5, undefined],
        ['zones', 'power', 7, { windowSeconds: 3 }],
        ['zones', 'heartRate', 5, undefined],
      ]);
    });

    it('is not offered for an activity without heart rate or power, and says why', () => {
      setup();
      expect(within(region()).getByRole('option', { name: 'Heart rate zones (not in this activity)' })).toBeDisabled();
      expect(within(region()).getByRole('list', { name: 'Not in this activity' })).toHaveTextContent(/Power zones.*: This activity has no power\./);
    });

    it('says it needs the maximum heart rate, offers the activity’s highest as such, and then stops asking', async () => {
      await fresh();
      expect(within(editor()).getByRole('status')).toHaveTextContent('Enter your maximum heart rate to draw these zones');
      expect(field('My maximum heart rate (bpm)').value).toBe('');
      // The ride's highest heart rate is 170 bpm; it is offered as that, not guessed.
      await userEvent.click(within(editor()).getByRole('button', { name: 'Use this activity’s highest: 170 bpm' }));
      expect(usePersonalStore.getState().personal).toEqual({ maxHeartRate: 170 });
      expect(within(editor()).queryByRole('status')).not.toBeInTheDocument();
      expect(field('My maximum heart rate (bpm)').value).toBe('170');
      await userEvent.click(within(editor()).getByRole('button', { name: 'Forget my maximum heart rate' }));
      expect(usePersonalStore.getState().personal).toEqual({});
      expect(within(editor()).getByRole('status')).toBeInTheDocument();
    });

    it('takes a figure typed in, keeps it inside its limits, and asks for the FTP of power zones', async () => {
      await fresh();
      fireEvent.change(field('My maximum heart rate (bpm)'), { target: { value: '188' } });
      expect(usePersonalStore.getState().personal).toEqual({ maxHeartRate: 188 });
      fireEvent.change(field('My maximum heart rate (bpm)'), { target: { value: '900' } });
      expect(usePersonalStore.getState().personal.maxHeartRate).toBe(230);
      await add('Power zones');
      expect(within(editor()).getByRole('status')).toHaveTextContent('Enter your FTP to draw these zones');
      expect(field('My FTP (W)')).toHaveAccessibleDescription(/50 to 600/);
      fireEvent.change(field('My FTP (W)'), { target: { value: '250' } });
      expect(usePersonalStore.getState().personal).toEqual({ maxHeartRate: 230, ftp: 250 });
    });

    it('needs no figure for bounds in absolute values', async () => {
      await fresh();
      await userEvent.selectOptions(field('Bounds are') as unknown as HTMLElement, 'value');
      expect(within(editor()).queryByRole('status')).not.toBeInTheDocument();
      expect(within(editor()).queryByLabelText('My maximum heart rate (bpm)')).not.toBeInTheDocument();
      expect((await layoutJson()).template.components[0]).toMatchObject({ zones: { basis: 'value' } });
    });

    it('edits each zone’s name, colour and bound, adds and removes zones, and resets them', async () => {
      await fresh();
      expect(field('Zone 1 name').value).toBe('Recovery');
      fireEvent.change(field('Zone 1 name'), { target: { value: 'Easy' } });
      fireEvent.change(field('Zone 2 colour'), { target: { value: '#123456' } });
      fireEvent.change(field('Zone 3 starts at (%)'), { target: { value: '72' } });
      let zones = ((await layoutJson()).template.components[0] as { zones: { zones: { name: string; color: string; from: number }[] } }).zones.zones;
      expect(zones[0]).toMatchObject({ name: 'Easy', from: 50 });
      expect(zones[1]!.color).toBe('#123456');
      expect(zones[2]!.from).toBe(72);

      await userEvent.click(within(editor()).getByRole('button', { name: 'Add a zone' }));
      expect(field('Zone 6 name').value).toBe('Zone 6');
      expect(field('Zone 6 starts at (%)').value).toBe('100');
      await userEvent.click(within(editor()).getByRole('button', { name: 'Remove the last zone' }));
      await userEvent.click(within(editor()).getByRole('button', { name: 'Remove the last zone' }));
      await userEvent.click(within(editor()).getByRole('button', { name: 'Remove the last zone' }));
      await userEvent.click(within(editor()).getByRole('button', { name: 'Remove the last zone' }));
      expect(within(editor()).getByRole('button', { name: 'Remove the last zone' })).toBeDisabled();
      zones = ((await layoutJson()).template.components[0] as { zones: { zones: typeof zones } }).zones.zones;
      expect(zones.map((zone) => zone.name)).toEqual(['Easy', 'Endurance']);
      for (let i = 0; i < 8; i += 1) await userEvent.click(within(editor()).getByRole('button', { name: 'Add a zone' }));
      expect(within(editor()).getByRole('button', { name: 'Add a zone' })).toBeDisabled();
      await userEvent.click(within(editor()).getByRole('button', { name: 'Reset the zones' }));
      expect(field('Zone 1 name').value).toBe('Recovery');
      expect(within(editor()).queryByLabelText('Zone 6 name')).not.toBeInTheDocument();
    });

    it('keeps a typed bound above the zone before it, and gives every control a name', async () => {
      await fresh();
      fireEvent.change(field('Zone 3 starts at (%)'), { target: { value: '10' } });
      const from = (((await layoutJson()).template.components[0] as { zones: { zones: { from: number }[] } }).zones.zones.map((zone) => zone.from));
      expect(from).toEqual([50, 60, 61, 80, 90]);
      // Each zone is a group of named fields.
      expect(within(editor()).getByRole('group', { name: 'Zone 4' })).toContainElement(field('Zone 4 name'));
      for (const control of within(editor()).getAllByRole('textbox')) expect(control).toHaveAccessibleName();
      for (const control of within(editor()).getAllByRole('spinbutton')) expect(control).toHaveAccessibleName();
      for (const control of within(editor()).getAllByRole('combobox')) expect(control).toHaveAccessibleName();
      for (const control of within(editor()).getAllByRole('checkbox')) expect(control).toHaveAccessibleName();
    });

    it('sets the shape and what is shown, and the smoothing, and keeps them in the layout', async () => {
      await fresh();
      await userEvent.selectOptions(within(editor()).getByLabelText('Shape'), 'arc');
      await userEvent.click(within(editor()).getByLabelText('The zone’s name'));
      await userEvent.click(within(editor()).getByLabelText('The time in each zone so far'));
      fireEvent.change(field('Smoothing (s)'), { target: { value: '4' } });
      expect((await layoutJson()).template.components[0]).toMatchObject({
        zones: { shape: 'arc', show: { number: true, name: false, value: true, timeInZone: true } },
        smoothing: { windowSeconds: 4 },
      });
    });

    it('offers the usual position, size, colours, text sizes and halo', async () => {
      await fresh();
      for (const label of ['From the left (%)', 'From the top (%)', 'Width (%)', 'Height (%)', 'Value colour', 'Label colour', 'Accent colour', 'Background (%)', 'Label size (%)', 'Value size (%)', 'Spacing (% of width)', 'Alignment', 'Halo colour', 'Halo (%)']) {
        expect(within(editor()).getByLabelText(label), label).toBeInTheDocument();
      }
    });

    it('switches the source, giving it its own zones and smoothing', async () => {
      await fresh();
      await userEvent.selectOptions(within(editor()).getByLabelText('Zones of'), 'power');
      expect(editor()).toHaveAccessibleName('Selected: Power zones');
      expect(field('Zone 7 name').value).toBe('Neuromuscular');
      expect(field('Smoothing (s)').value).toBe('3');
      expect((await layoutJson()).template.components[0]).toMatchObject({ source: { metric: 'power' }, zones: { source: 'power' } });
    });

    it('leaves the reader’s figures out of a saved layout unless the box is ticked, which it is not by default', async () => {
      await fresh();
      fireEvent.change(field('My maximum heart rate (bpm)'), { target: { value: '187' } });
      const box = within(region()).getByLabelText('Include my maximum heart rate and FTP') as HTMLInputElement;
      expect(box.checked).toBe(false);
      const plain = await layoutJson();
      expect(JSON.stringify(plain)).not.toContain('187');
      expect(JSON.stringify(plain)).not.toContain('personal');
      expect(within(region()).getByRole('status', { name: 'Layout file result' })).toHaveTextContent('Your maximum heart rate and FTP are not in it.');
      const included = await saveWithFigures();
      expect(included.template.components[0]).toMatchObject({ zones: { personal: { maxHeartRate: 187 } } });
      expect(within(region()).getByRole('status', { name: 'Layout file result' })).toHaveTextContent('It holds the maximum heart rate and FTP you asked to include');
    });

    it('shows the box only when there are zones to hold the figures', async () => {
      setup(athlete());
      expect(within(region()).queryByLabelText('Include my maximum heart rate and FTP')).not.toBeInTheDocument();
      await add('Speed');
      expect(within(region()).queryByLabelText('Include my maximum heart rate and FTP')).not.toBeInTheDocument();
      await add('Heart rate zones');
      expect(within(region()).getByLabelText('Include my maximum heart rate and FTP')).toBeInTheDocument();
    });

    it('opens a layout with figures in it, offers to use them, and uses them only when told to', async () => {
      await fresh();
      fireEvent.change(field('My maximum heart rate (bpm)'), { target: { value: '187' } });
      const json = await saveWithFigures();
      usePersonalStore.getState().clear();
      await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'shared.json', { type: 'application/json' }));
      expect(await within(region()).findByText('Opened the layout in shared.json.')).toBeInTheDocument();
      // Not taken on its own: the session stays as the reader had it.
      expect(usePersonalStore.getState().personal).toEqual({});
      const offer = within(region()).getByRole('group', { name: 'Figures in this layout' });
      expect(offer).toHaveTextContent('a maximum heart rate of 187 bpm');
      await userEvent.click(within(offer).getByRole('button', { name: 'Use the figures in this layout' }));
      expect(usePersonalStore.getState().personal).toEqual({ maxHeartRate: 187 });
      expect(within(region()).queryByRole('group', { name: 'Figures in this layout' })).not.toBeInTheDocument();
    });

    it('opens a layout without figures as it opens any, with nothing to offer', async () => {
      await fresh();
      const json = await layoutJson();
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'plain.json', { type: 'application/json' }));
      expect(await within(region()).findByText('Opened the layout in plain.json.')).toBeInTheDocument();
      expect(within(region()).queryByRole('group', { name: 'Figures in this layout' })).not.toBeInTheDocument();
    });

    it('a layout that held the figures does not keep them when saved again unticked', async () => {
      await fresh();
      fireEvent.change(field('My maximum heart rate (bpm)'), { target: { value: '187' } });
      const json = await saveWithFigures();
      usePersonalStore.getState().clear();
      await userEvent.click(within(region()).getByLabelText('Include my maximum heart rate and FTP'));
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'shared.json', { type: 'application/json' }));
      await within(region()).findByText('Opened the layout in shared.json.');
      expect(JSON.stringify(await layoutJson())).not.toContain('187');
    });

    it('opens a layout whose zones cannot be read, with the component kept and the defaults offered', async () => {
      await fresh();
      const json = await layoutJson();
      (json.template.components[0] as { zones: { zones: unknown[] } }).zones.zones = [];
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'broken.json', { type: 'application/json' }));
      expect(await within(region()).findByText('Opened the layout in broken.json.')).toBeInTheDocument();
      expect(names()).toEqual(['Heart rate zones']);
      await userEvent.click(within(elements()!).getByRole('button', { name: 'Heart rate zones' }));
      expect(within(editor()).getByRole('status')).toHaveTextContent('These zones could not be read');
      await userEvent.click(within(editor()).getByRole('button', { name: 'Use the default zones' }));
      expect(field('Zone 1 name').value).toBe('Recovery');
    });

    it('leaves zones out of a layout opened in a still, such as the map image, and says so', async () => {
      const activity = athlete();
      const host = { title: 'Figures', intro: 'x', frame: { width: 1280, height: 720 }, timeline: buildOverlayTimeline(activity, { video: { durationSeconds: 60 } }), seconds: 0, onSeek: () => {}, onComponentsChange: () => {}, still: true };
      render(<CustomCanvas activity={activity} offsetSeconds={0} units="metric" readerTimeZone="UTC" host={host} />);
      expect(within(screen.getByRole('region', { name: 'Figures' })).queryByRole('option', { name: 'Heart rate zones' })).not.toBeInTheDocument();
      const json = { kind: 'opentrack-overlay-layout', version: 1, image: { width: 1280, height: 720 }, template: { version: 2, name: 'x', style: {}, components: [{ id: 'z', type: 'zones', visible: true, rect: { x: 0, y: 0, width: 0.3, height: 0.2 }, unitMode: 'auto', style: {}, source: { kind: 'metric', metric: 'heartRate' } }] } };
      await userEvent.upload(screen.getByTestId('canvas-layout-input'), new File([JSON.stringify(json)], 'z.json', { type: 'application/json' }));
      expect(await screen.findByText('Zones, dials, charts, gradient indicators, compasses and splits were left out: this picture shows no moment of the activity.')).toBeInTheDocument();
    });

    it('stores nothing on the device: the figures are in memory for the session, and not in any storage', async () => {
      await fresh();
      fireEvent.change(field('My maximum heart rate (bpm)'), { target: { value: '187' } });
      await saveWithFigures();
      expect(usePersonalStore.getState().personal).toEqual({ maxHeartRate: 187 });
      const everything = [...Object.keys(localStorage), ...Object.keys(sessionStorage)].map((key) => `${key}=${localStorage.getItem(key) ?? sessionStorage.getItem(key)}`);
      expect(everything.filter((entry) => !entry.startsWith('opentrack-viewer:theme'))).toEqual([]);
      expect(JSON.stringify(everything)).not.toContain('187');
    });
  });
});

describe('the route inset’s view, shape, trail and map (AV-1023, TD-092)', () => {
  const layoutRoute = async (index = 0) => {
    const json = await layoutJson();
    return json.template.components.filter((component) => component.type === 'routeInset')[index] as Record<string, unknown> & { routeInset?: Record<string, unknown> };
  };
  const select = (label: string, value: string) => userEvent.selectOptions(within(editor()).getByLabelText(label), value);

  it('starts as it always was: the whole route, north up, no map, and nothing saved of settings', async () => {
    setup();
    await add('Route with position');
    expect(within(editor()).getByLabelText('View')).toHaveValue('whole');
    expect(within(editor()).getByLabelText('Shape')).toHaveValue('square');
    expect(within(editor()).getByLabelText('Map behind the line')).toHaveValue('none');
    expect(within(editor()).queryByLabelText('Zoom')).toBeNull();
    expect(within(editor()).queryByLabelText('Orientation')).toBeNull();
    expect((await layoutRoute()).routeInset).toBeUndefined();
  });

  it('follows the position at a zoom, north up or heading up, and keeps them in the layout', async () => {
    setup();
    await add('Route with position');
    await select('View', 'follow');
    expect(field('Zoom').value).toBe('15');
    fireEvent.change(field('Zoom'), { target: { value: '17.5' } });
    await select('Orientation', 'heading');
    expect(await layoutRoute()).toMatchObject({ routeInset: { view: 'follow', zoom: 17.5, orientation: 'heading' } });
    // Out of range is kept inside it.
    fireEvent.change(field('Zoom'), { target: { value: '30' } });
    expect((await layoutRoute()).routeInset).toMatchObject({ zoom: 18 });
    await select('View', 'whole');
    expect(within(editor()).queryByLabelText('Zoom')).toBeNull();
  });

  it('sets the shape, the border, the trail, the route ahead and the line', async () => {
    setup();
    await add('Route with position');
    await select('Shape', 'round');
    fireEvent.change(field('Border width (px)'), { target: { value: '6' } });
    fireEvent.change(field('Border colour'), { target: { value: '#ff0000' } });
    await select('Trail behind', 'last');
    expect(field('Trail length (minutes)').value).toBe('10');
    fireEvent.change(field('Trail length (minutes)'), { target: { value: '5' } });
    await select('Route ahead', 'dimmed');
    fireEvent.change(field('Line width (% of the inset)'), { target: { value: '5' } });
    const route = await layoutRoute();
    expect(route.routeInset).toMatchObject({ shape: 'round', border: { color: '#ff0000' }, trail: 5, ahead: 'dimmed', lineWidth: 0.05 });
    expect((route.routeInset!.border as { width: number }).width).toBeGreaterThan(0);
    await select('Trail behind', 'all');
    expect((await layoutRoute()).routeInset).toMatchObject({ trail: 'all' });
  });

  it('turns the map on with the notice, the style and the way the export treats it', async () => {
    setup();
    await add('Route with position');
    await select('Map behind the line', 'openfreemap');
    expect(within(editor()).getByText(/tiles are fetched from OpenFreeMap, which learns the area shown\. No privacy trim is set/)).toBeInTheDocument();
    expect(within(editor()).getByText(/waits for every tile/)).toBeInTheDocument();
    expect(within(editor()).getByLabelText('Map style')).toHaveValue('liberty');
    await select('Map style', 'dark');
    expect((await layoutRoute()).routeInset).toMatchObject({ map: { provider: 'openfreemap', style: 'dark' } });
    await select('Map behind the line', 'maptiler');
    expect(within(editor()).getByLabelText('Map style')).toHaveValue('satellite');
    expect(within(editor()).getByLabelText('MapTiler key')).toHaveAttribute('type', 'password');
    expect(within(editor()).getByText(/PNG sequence refuses it/)).toBeInTheDocument();
    expect(within(editor()).getByText(/tiles are fetched from MapTiler/)).toBeInTheDocument();
    // The key is the page's, never in the layout.
    await userEvent.type(within(editor()).getByLabelText('MapTiler key'), 'sekrit');
    expect(JSON.stringify(await layoutJson())).not.toContain('sekrit');
    await select('Map behind the line', 'none');
    expect(within(editor()).queryByLabelText('Map style')).toBeNull();
  });

  it('says the privacy trim keeps the ends out only when one is set, in a status line that is always there', async () => {
    setup();
    await add('Route with position');
    const status = () => within(editor()).getAllByRole('status').find((element) => element.classList.contains('overlay-controls__note'))!;
    expect(status()).toHaveTextContent('');
    await select('Map behind the line', 'openfreemap');
    expect(status()).toHaveTextContent(/No privacy trim is set/);
    fireEvent.change(within(region()).getByLabelText('Hide from the start (%)'), { target: { value: '10' } });
    expect(status()).toHaveTextContent('The privacy trim keeps the start and end out of every request.');
    await select('Map behind the line', 'none');
    expect(status()).toHaveTextContent('');
  });

  it('offers no third map, with the reason, and a map can be turned off to free one', async () => {
    setup();
    for (let i = 0; i < 3; i += 1) {
      await add('Route with position');
      if (i < 2) await select('Map behind the line', 'openfreemap');
    }
    const choice = within(editor()).getByLabelText('Map behind the line');
    expect(within(choice).getByRole('option', { name: 'OpenFreeMap' })).toBeDisabled();
    expect(within(choice).getByRole('option', { name: /MapTiler/ })).toBeDisabled();
    expect(within(editor()).getByText(/At most 2 insets in one overlay show a map/)).toBeInTheDocument();
  });

  it('opens a layout with a third map as a line only, with a warning', async () => {
    setup();
    await add('Route with position');
    const json = await layoutJson();
    const base = json.template.components[0]!;
    const map = { view: 'whole', map: { provider: 'openfreemap', style: 'liberty' } };
    const file = { ...json, template: { ...json.template, components: ['a', 'b', 'c'].map((id) => ({ ...base, id, routeInset: map })) } };
    fireEvent.change(screen.getByTestId('canvas-layout-input'), { target: { files: [new File([JSON.stringify(file)], 'maps.json', { type: 'application/json' })] } });
    expect(await screen.findByText(/at most 2 maps/)).toBeInTheDocument();
    const providers = (await layoutJson()).template.components.map((component) => (component.routeInset as { map: { provider: string } }).map.provider);
    expect(providers).toEqual(['openfreemap', 'openfreemap', 'none']);
  });

  it('keeps the line colour field as the text colour, and a colour from a file for the inset alone gives way to it', async () => {
    setup();
    await add('Route with position');
    fireEvent.change(field('Line colour'), { target: { value: '#00ff00' } });
    expect(await layoutRoute()).toMatchObject({ style: { textColor: '#00ff00' } });
  });

  it('is exported in the layout as the inset’s own setting, with nothing of the activity', async () => {
    setup();
    await add('Route with position');
    await select('View', 'follow');
    await select('Map behind the line', 'openfreemap');
    const json = await layoutJson();
    expect(JSON.stringify(json)).not.toMatch(/"(lat|lon|time)"/);
    expect((await layoutRoute()).routeInset).toMatchObject({ view: 'follow', map: { provider: 'openfreemap' } });
  });
});

describe('a component shown for part of the video (AV-1029, TD-101)', () => {
  const shown = () => within(editor()).getByRole('group', { name: 'Shown' });
  const saved0 = async () => (await layoutJson()).template.components[0]!;
  const undo = () => userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
  const type = (label: string, value: string) => {
    fireEvent.change(within(shown()).getByLabelText(label), { target: { value } });
    fireEvent.blur(within(shown()).getByLabelText(label));
  };

  it('shows a component always, until a window is chosen, and writes none for Always', async () => {
    setup();
    await add('Speed');
    expect(within(shown()).getByRole('radio', { name: 'Always' })).toBeChecked();
    expect(within(shown()).queryByLabelText('From')).not.toBeInTheDocument();
    expect(await saved0()).not.toHaveProperty('visibility');
  });

  it('sets From … to … in m:ss, with fades, in one Undo step each, and clamps the fades to the window', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'From … to …' }));
    type('From', '0:10');
    type('To', '0:20.5');
    expect(await saved0()).toMatchObject({ visibility: { from: 10, to: 20.5 } });
    type('Fade in (s)', '4');
    type('Fade out (s)', '30');
    expect((await saved0()).visibility).toEqual({ from: 10, to: 20.5, fadeIn: 4, fadeOut: 10 });
    expect(shown()).toHaveTextContent('Shown from 0:10 to 0:20.5, fading in over 4 s, fading out over 10 s.');
    await undo();
    expect((await saved0()).visibility).toEqual({ from: 10, to: 20.5, fadeIn: 4 });
  });

  it('keeps what is typed, with a reason, when it is not a time or the end is not after the start', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'From … to …' }));
    type('From', '0:10');
    type('To', 'soon');
    expect(within(shown()).getByLabelText('To')).toHaveValue('soon');
    expect(within(shown()).getByLabelText('To')).toBeInvalid();
    expect(within(shown()).getByLabelText('To')).toHaveAccessibleDescription(/"soon" is not a time/);
    type('To', '0:05');
    expect(within(shown()).getByLabelText('To')).toHaveAccessibleDescription(/not after the start/);
    expect((await saved0()).visibility).toEqual({ from: 10 });
  });

  it('applies a field when it is left, so typing it through is one Undo step, and a From after To is refused', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'From … to …' }));
    type('From', '0:10');
    type('To', '0:30');
    type('Fade in (s)', '5');
    const to = within(shown()).getByLabelText('To');
    await userEvent.clear(to);
    await userEvent.type(to, '0:35');
    // Nothing is written until it is left, so the fade is not clamped by "0:3" on the way.
    await userEvent.tab();
    expect((await saved0()).visibility).toEqual({ from: 10, to: 35, fadeIn: 5 });
    await undo();
    expect((await saved0()).visibility).toEqual({ from: 10, to: 30, fadeIn: 5 });
    type('From', '0:50');
    expect(within(shown()).getByLabelText('From')).toHaveAccessibleDescription(/not before the end/);
    expect((await saved0()).visibility).toEqual({ from: 10, to: 30, fadeIn: 5 });
  });

  it('shows the window again under From … to … when Undo brings it back after Always', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'From … to …' }));
    type('From', '0:10');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'Always' }));
    await undo();
    expect(within(shown()).getByRole('radio', { name: 'From … to …' })).toBeChecked();
    expect(within(shown()).getByLabelText('From')).toHaveValue('0:10');
  });

  it('writes to = from + N for For … seconds from …, and moves the end with the start', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'For … seconds from …' }));
    type('From', '0:10');
    type('For (s)', '8');
    expect((await saved0()).visibility).toEqual({ from: 10, to: 18 });
    expect(within(shown()).getByLabelText('For (s)')).toHaveValue('8');
    type('From', '0:30');
    expect((await saved0()).visibility).toEqual({ from: 30, to: 38 });
  });

  it('sets a time to the playhead, the canvas’s own moment', async () => {
    setup();
    await add('Speed');
    await userEvent.click(within(shown()).getByRole('radio', { name: 'From … to …' }));
    fireEvent.change(within(region()).getByLabelText('Canvas time'), { target: { value: '12' } });
    await userEvent.click(within(shown()).getByRole('button', { name: 'Set to the playhead, from' }));
    fireEvent.change(within(region()).getByLabelText('Canvas time'), { target: { value: '30' } });
    await userEvent.click(within(shown()).getByRole('button', { name: 'Set to the playhead, to' }));
    expect((await saved0()).visibility).toEqual({ from: 12, to: 30 });
    // Back to Always clears the window.
    await userEvent.click(within(shown()).getByRole('radio', { name: 'Always' }));
    expect(await saved0()).not.toHaveProperty('visibility');
  });

  it('marks the selected component’s window on the time slider, and says it in text', async () => {
    const { container } = setup();
    await add('Speed');
    expect(container.querySelector('.overlay-preview__window')).toBeNull();
    await userEvent.click(within(shown()).getByRole('radio', { name: 'From … to …' }));
    type('From', '0:15');
    type('To', '0:30');
    const band = container.querySelector('.overlay-preview__window') as HTMLElement;
    expect(band).toHaveAttribute('aria-hidden', 'true');
    expect(band.style.left).toBe('25%');
    expect(band.style.width).toBe('25%');
  });

  it('is not offered on a still', () => {
    const activity = ride();
    const host = { title: 'Figures', intro: 'x', frame: { width: 1280, height: 720 }, timeline: buildOverlayTimeline(activity, { video: { durationSeconds: 60 } }), seconds: 0, onSeek: () => {}, onComponentsChange: () => {}, still: true };
    render(<CustomCanvas activity={activity} offsetSeconds={0} units="metric" readerTimeZone="UTC" host={host} />);
    expect(screen.queryByRole('group', { name: 'Shown' })).not.toBeInTheDocument();
  });
});

describe('an image on the canvas (AV-1030, TD-102)', () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const logo = (name = 'logo.png', bytes: Uint8Array = PNG) => new File([bytes as BlobPart], name, { type: 'image/png' });
  const closed = vi.fn();
  const choose = async (file: File) => {
    await userEvent.selectOptions(within(region()).getByLabelText('Add'), within(region()).getByRole('option', { name: 'Image from a file' }));
    // The button opens the browser's picker; the file arrives at the input it opens.
    fireEvent.change(within(region()).getByTestId('canvas-image-input'), { target: { files: [file] } });
  };

  beforeEach(() => {
    closed.mockClear();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 200, height: 100, close: closed })));
  });

  it('adds a picture from a file as an element, named for the file, selected, with its fit and opacity to edit', async () => {
    setup();
    await choose(logo());
    expect(await within(region()).findByText(/Added logo\.png/)).toBeTruthy();
    expect(names()).toEqual(['Image: logo.png']);
    expect(editor()).toBeTruthy();
    await userEvent.selectOptions(field('Fit'), 'cover');
    fireEvent.change(field('Opacity (%)'), { target: { value: '40' } });
    fireEvent.blur(field('Opacity (%)'));
    const saved = (await layoutJson()).template.components[0]! as { image: { fit: string; opacity: number; name: string; src: string } };
    expect(saved.image).toMatchObject({ fit: 'cover', opacity: 0.4, name: 'logo.png' });
    // The layout file carries the picture itself.
    expect(saved.image.src).toMatch(/^data:image\/png;base64,/);
  });

  it('refuses a file of another kind, one too large and one that will not decode, each with its reason, and adds nothing', async () => {
    setup();
    await choose(logo('notes.png', new TextEncoder().encode('just words')));
    expect((await within(region()).findByRole('alert')).textContent).toMatch(/notes\.png is not a PNG, JPEG, WebP or SVG/);
    await choose(Object.defineProperty(logo('big.png'), 'size', { value: 2 * 1024 * 1024 + 1 }));
    await vi.waitFor(() => expect(within(region()).getByRole('alert').textContent).toMatch(/big\.png is larger than 2 MB/));
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error('bad'));
    await choose(logo('torn.png'));
    await vi.waitFor(() => expect(within(region()).getByRole('alert').textContent).toMatch(/torn\.png could not be read as a picture/));
    expect(names()).toEqual([]);
  });

  it('opens a layout whose picture cannot be read with the element and the reason, and replacing the picture mends it', async () => {
    setup();
    const layout = {
      kind: 'opentrack-overlay-layout',
      version: 1,
      image: { width: 1920, height: 1080 },
      template: { version: 2, name: 'x', style: {}, components: [{ id: 'logo-1', type: 'image', visible: true, unitMode: 'auto', style: {}, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, image: { src: 'https://example.com/a.png', fit: 'contain', opacity: 1, name: 'a.png' } }] },
    };
    fireEvent.change(screen.getByTestId('canvas-layout-input'), { target: { files: [new File([JSON.stringify(layout)], 'layout.json', { type: 'application/json' })] } });
    await vi.waitFor(() => expect(names()).toEqual(['Image: a.png']));
    // Decoding it fails: the editor says why, in an alert, beside the way out.
    vi.mocked(createImageBitmap).mockRejectedValue(new Error('no picture'));
    await userEvent.click(within(region()).getByRole('button', { name: 'Image: a.png' }));
    await vi.waitFor(() => expect(within(editor()).getAllByRole('alert')[0]!.textContent).toMatch(/Replace it with a file below/));
    vi.mocked(createImageBitmap).mockResolvedValue({ width: 10, height: 10, close: closed } as unknown as ImageBitmap);
    await userEvent.upload(within(editor()).getByLabelText('Replace the picture'), logo('new.png'));
    await vi.waitFor(() => expect(within(editor()).queryByRole('alert')).toBeNull());
    expect(names()).toEqual(['Image: new.png']);
  });
});

describe('the font of the layout and of a component (AV-1031, TD-103)', () => {
  let fonts: ReturnType<typeof stubFonts>;
  beforeEach(() => {
    fonts = stubFonts();
  });
  afterEach(() => fonts.unstub());

  const layoutFont = () => within(region()).getByLabelText('Layout font') as HTMLSelectElement;
  const openLayout = (template: object) =>
    fireEvent.change(screen.getByTestId('canvas-layout-input'), {
      target: { files: [new File([JSON.stringify({ kind: 'opentrack-overlay-layout', version: 1, image: { width: 1920, height: 1080 }, template })], 'layout.json', { type: 'application/json' })] },
    });
  const note = { id: 'note-1', type: 'label', content: 'Morning ride', visible: true, unitMode: 'auto', style: {}, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, text: { align: 'left', weight: 'bold' } };

  it('offers the system font, the four bundled fonts and a file, with System font as the default', () => {
    setup();
    expect(layoutFont()).toHaveValue('');
    expect([...layoutFont().options].map((option) => option.textContent)).toEqual(['System font', 'Inter', 'Roboto Condensed', 'JetBrains Mono', 'Oswald', 'Load a font file…']);
    // Nothing is fetched until a font is chosen.
    expect(fonts.requests).toEqual([]);
  });

  it('loads a bundled font from the app’s own path when chosen, keeps only its name in the layout, and a component overrides it', async () => {
    setup();
    await add('Text');
    await userEvent.selectOptions(layoutFont(), 'Oswald');
    await vi.waitFor(() => expect(layoutFont()).toHaveValue('Oswald'));
    expect(fonts.requests).toEqual(['/fonts/oswald/oswald-latin-400-normal.woff2', '/fonts/oswald/oswald-latin-700-normal.woff2']);
    expect(fonts.registered).toEqual([{ family: 'Oswald', weight: '400' }, { family: 'Oswald', weight: '700' }]);

    // The component follows the layout until it is given a font of its own.
    const own = within(editor()).getByLabelText('Font') as HTMLSelectElement;
    expect(own).toHaveValue('');
    expect(own.options[0]!.textContent).toBe('Layout’s font');
    await userEvent.selectOptions(own, 'Inter');
    await vi.waitFor(() => expect((within(editor()).getByLabelText('Font') as HTMLSelectElement).value).toBe('Inter'));
    let json = await layoutJson();
    expect((json.template as unknown as { style: { fontFamily: string } }).style.fontFamily).toBe('Oswald');
    expect(json.template.components[0]!.style).toMatchObject({ fontFamily: 'Inter' });
    // The file is never in the layout.
    expect(JSON.stringify(json)).not.toMatch(/base64|bytes/);

    await userEvent.selectOptions(within(editor()).getByLabelText('Font'), 'Layout’s font');
    json = await layoutJson();
    expect(json.template.components[0]!.style).not.toHaveProperty('fontFamily');
    // Back to the system font for the layout.
    await userEvent.selectOptions(layoutFont(), 'System font');
    json = await layoutJson();
    expect((json.template as unknown as { style: object }).style).not.toHaveProperty('fontFamily');
  });

  it('loads a file of the reader’s, offers it under its name, and uses it for the layout', async () => {
    setup();
    await userEvent.selectOptions(layoutFont(), 'Load a font file…');
    fireEvent.change(within(region()).getByLabelText('Layout font: font file'), { target: { files: [fontFile('Fira Sans.woff2')] } });
    await vi.waitFor(() => expect(layoutFont()).toHaveValue('Fira Sans'));
    expect([...layoutFont().options].map((option) => option.textContent)).toContain('Fira Sans');
    expect(fonts.registered).toEqual([{ family: 'Fira Sans', weight: '400' }]);
    // Nothing was fetched for it: it was read on this device.
    expect(fonts.requests).toEqual([]);
  });

  it('refuses a file that is not a font, one too large and one the browser cannot load, each with the reason, and offers nothing', async () => {
    setup();
    const choose = async (file: File) => {
      fireEvent.change(within(region()).getByLabelText('Layout font: font file'), { target: { files: [file] } });
    };
    const message = () => region().querySelector('p[aria-live="assertive"]')!.textContent;
    await choose(fontFile('notes.ttf', NOT_A_FONT));
    await vi.waitFor(() => expect(message()).toBe('notes.ttf is not a TTF, OTF, WOFF or WOFF2 font.'));
    await choose(Object.defineProperty(fontFile('huge.otf'), 'size', { value: 10 * 1024 * 1024 + 1 }));
    await vi.waitFor(() => expect(message()).toBe('huge.otf is larger than 10 MB.'));
    await choose(fontFile('torn.woff', [0x77, 0x4f, 0x46, 0x46, ...FAILING]));
    await vi.waitFor(() => expect(message()).toMatch(/^torn\.woff could not be read as a font/));
    expect([...layoutFont().options].map((option) => option.textContent)).toEqual(['System font', 'Inter', 'Roboto Condensed', 'JetBrains Mono', 'Oswald', 'Load a font file…']);
    expect(layoutFont()).toHaveValue('');
  });

  it('says a layout’s font is not loaded here, draws in the system font, and mends it when the file is loaded', async () => {
    setup();
    openLayout({ version: 2, name: 'x', style: { fontFamily: 'Brand Sans' }, components: [note] });
    const group = await within(region()).findByRole('group', { name: 'Fonts this layout needs' });
    expect(group).toHaveTextContent('This layout uses Brand Sans, which is not loaded here. It is drawn in the system font.');
    // The layout still names it, and the select says it is not here.
    expect(layoutFont()).toHaveValue('Brand Sans');
    expect(within(region()).getByRole('option', { name: 'Brand Sans (not loaded)' })).toBeTruthy();
    // The button says which font the file is for; the browser's picker then hands the file to the input.
    await userEvent.click(within(group).getByRole('button', { name: 'Load Brand Sans…' }));
    fireEvent.change(within(group).getByLabelText('Font file'), { target: { files: [fontFile('anything.ttf')] } });
    await vi.waitFor(() => expect(within(region()).queryByRole('group', { name: 'Fonts this layout needs' })).toBeNull());
    expect(fonts.registered).toEqual([{ family: 'Brand Sans', weight: '400' }]);
    expect(layoutFont()).toHaveValue('Brand Sans');
  });

  it('opens a layout that names a bundled font by loading it, and an older layout, with no font, unchanged', async () => {
    setup();
    openLayout({ version: 2, name: 'x', style: { fontFamily: 'JetBrains Mono' }, components: [{ ...note, style: { fontFamily: 'Inter' } }] });
    await vi.waitFor(() => expect(fonts.registered.map((face) => face.family).sort()).toEqual(['Inter', 'Inter', 'JetBrains Mono', 'JetBrains Mono']));
    expect(within(region()).queryByRole('group', { name: 'Fonts this layout needs' })).toBeNull();
    expect(layoutFont()).toHaveValue('JetBrains Mono');
    openLayout({ version: 2, name: 'old', style: {}, components: [note] });
    await vi.waitFor(() => expect(layoutFont()).toHaveValue(''));
    expect(within(region()).queryByRole('group', { name: 'Fonts this layout needs' })).toBeNull();
    expect((await layoutJson()).template.components[0]!.style).toEqual({});
  });

  it('measures the figures’ boxes in a new layout font, as one change that Undo takes back', async () => {
    // The test canvas measures Oswald's letters wider than the system font's.
    setup();
    await add('Speed');
    const width = async () => (await layoutJson()).template.components[0]!.rect as { width: number };
    const before = (await width()).width;
    await userEvent.selectOptions(layoutFont(), 'Oswald');
    await vi.waitFor(async () => expect((await width()).width).toBeGreaterThan(before));
    await userEvent.click(within(region()).getByRole('button', { name: 'Undo' }));
    expect((await width()).width).toBe(before);
    // The font goes back with the boxes: Undo never leaves Oswald drawn in a box sized for the system font.
    expect(layoutFont()).toHaveValue('');
  });

  it('lists the four fonts’ licences with a link to each licence file shipped beside the font', async () => {
    setup();
    const list = within(region()).getByRole('list', { name: 'Font licences' });
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Inter: SIL Open Font License 1.1, Copyright 2016 The Inter Project Authors. Licence',
      'Roboto Condensed: SIL Open Font License 1.1, Copyright 2011 Google Inc.. Licence',
      'JetBrains Mono: SIL Open Font License 1.1, Copyright 2020 The JetBrains Mono Project Authors. Licence',
      'Oswald: SIL Open Font License 1.1, Copyright 2016 The Oswald Project Authors. Licence',
    ]);
    expect(within(list).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/fonts/inter/OFL.txt',
      '/fonts/roboto-condensed/OFL.txt',
      '/fonts/jetbrains-mono/OFL.txt',
      '/fonts/oswald/OFL.txt',
    ]);
  });
});

describe('the elevation profile’s climbs in the canvas editor (AV-1036)', () => {
  const climbing = () => ride((i) => ({ elevationMeters: 100 + i }));
  const profile = async () => (await layoutJson()).template.components.find((component) => component.type === 'elevationProfile')!;

  it('offers Mark the climbs, off for a profile from the Add list, and saves it on and off', async () => {
    setup(climbing());
    await add('Elevation profile');
    const box = within(editor()).getByRole('checkbox', { name: 'Mark the climbs' });
    expect(box).not.toBeChecked();
    expect(await profile()).not.toHaveProperty('elevationProfile');
    await userEvent.click(box);
    expect(within(editor()).getByRole('checkbox', { name: 'Mark the climbs' })).toBeChecked();
    expect(await profile()).toMatchObject({ elevationProfile: { climbs: true } });
    await userEvent.click(within(editor()).getByRole('checkbox', { name: 'Mark the climbs' }));
    expect(await profile()).not.toHaveProperty('elevationProfile');
  });

  it('offers the profile of a predefined entry with the climbs marked, and the two figures in the Add list', async () => {
    setup(climbing());
    await add('Elevation profile (Any sport)');
    expect(within(editor()).getByRole('checkbox', { name: 'Mark the climbs' })).toBeChecked();
    await add('Distance to the top');
    expect(within(editor()).queryByRole('checkbox', { name: 'Mark the climbs' })).not.toBeInTheDocument();
    expect(within(editor()).queryByLabelText('Smoothing (s)')).not.toBeInTheDocument();
    await add('Height to the top');
    expect(names()).toEqual(['Elevation profile', 'Distance to the top', 'Height to the top']);
  });
});
