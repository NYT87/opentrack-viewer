import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorDataPanel } from './EditorDataPanel';
import type { Activity } from '../domain/activity';
import type { OverlayMedia, OverlayVideo } from '../state/overlayStore';
import { makeActivity } from '../test/helpers/activity';
import { readZip } from '../test/helpers/zipReader';

/** AV-1033 (TD-105). The panel: what it offers, why a button is off, and the files it hands over. */

const T0 = new Date('2026-10-01T08:00:00Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

const ride: Activity = {
  ...makeActivity(
    Array.from({ length: 61 }, (_, s) => ({
      time: at(s),
      lat: 10 + s * 0.0001,
      lon: 20 + s * 0.0001,
      distanceMeters: 50 * s,
      speedMetersPerSecond: 5,
      heartRateBpm: 120,
    })),
  ),
  laps: [0, 30].map((start, index) => ({ index, startTime: at(start) })),
};
const video: OverlayVideo = {
  file: new File(['x'], 'GH010042.mp4', { type: 'video/mp4' }),
  timing: { durationSeconds: 60, frameIntervalSeconds: 1 / 25, start: T0 },
};
const media: OverlayMedia = { width: 1920, height: 1080, durationSeconds: 60 };

function setup(props: Partial<React.ComponentProps<typeof EditorDataPanel>> = {}) {
  const save = vi.fn<(blob: Blob, fileName: string) => void>();
  render(<EditorDataPanel video={video} activity={ride} offsetSeconds={0} units="metric" media={media} save={save} {...props} />);
  return { save };
}

const textOf = async (save: ReturnType<typeof setup>['save'], call = 0) => save.mock.calls[call]![0].text();
const button = (name: RegExp | string) => screen.getByRole('button', { name });

afterEach(cleanup);

describe('Data for editors', () => {
  it('offers the figures the activity has, some chosen, and positions off', () => {
    setup();
    expect(screen.getByRole('region', { name: 'Data for editors' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Speed' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Heart rate' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Pace' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Power' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Include positions' })).not.toBeChecked();
    expect(screen.getByText(/The privacy trim applies/)).toBeInTheDocument();
  });

  it('links to the guides for video editors (AV-1035)', () => {
    setup();
    expect(screen.getByRole('link', { name: /^Guides for video editors/ })).toHaveAttribute('href', '#/guides');
  });

  it('has one button for each format', () => {
    setup();
    for (const name of [
      'After Effects data (mgJSON)',
      'Per-frame CSV',
      'Per-frame JSON',
      'Captions (SRT)',
      'Captions (WebVTT)',
      'Markers for Final Cut and Resolve (FCPXML)',
      'Markers for Premiere (XML)',
      'Markers for Resolve (EDL)',
    ]) {
      expect(button(name)).toBeEnabled();
    }
  });

  it('downloads the CSV named after the video, at the video’s rate, with no positions', async () => {
    const { save } = setup();
    await userEvent.click(button('Per-frame CSV'));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]![1]).toBe('GH010042-frames.csv');
    const lines = (await textOf(save)).split('\r\n');
    expect(lines[0]).toBe('frame,export_seconds,video_seconds,speed (m/s),distance (m),heartRate (bpm)');
    expect(lines).toHaveLength(60 * 25 + 2);
    expect(lines[0]).not.toMatch(/latitude/);
    expect(await screen.findByText('Per-frame CSV saved.')).toBeInTheDocument();
  });

  it('writes positions only after Include positions is chosen', async () => {
    const { save } = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Include positions' }));
    await userEvent.click(button('Per-frame CSV'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const lines = (await textOf(save)).split('\r\n');
    expect(lines[0]).toMatch(/latitude \(degrees\),longitude \(degrees\)$/);
    expect(lines[1]).toMatch(/,10,20$/);
  });

  it('hides the route the privacy trim hides', async () => {
    const { save } = setup({ privacyTrim: { start: 0.2, end: 0 } });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Include positions' }));
    await userEvent.click(button('Per-frame CSV'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const lines = (await textOf(save)).split('\r\n');
    expect(lines[1]!.endsWith(',,')).toBe(true);
    expect(lines[lines.length - 2]).toMatch(/,10\.\d+,20\.\d+$/);
  });

  it('downloads JSON, captions and markers', async () => {
    const { save } = setup();
    for (const name of ['Per-frame JSON', 'Captions (SRT)', 'Captions (WebVTT)', 'Markers for Final Cut and Resolve (FCPXML)', 'Markers for Premiere (XML)', 'Markers for Resolve (EDL)']) {
      await userEvent.click(button(name));
      await waitFor(() => expect(button(name)).toBeEnabled());
    }
    expect(save.mock.calls.map((call) => call[1])).toEqual([
      'GH010042-frames.json',
      'GH010042.srt',
      'GH010042.vtt',
      'GH010042-markers.fcpxml',
      'GH010042-markers.xml',
      'GH010042-markers.edl',
    ]);
    expect(JSON.parse(await textOf(save, 0)).frameCount).toBe(1500);
    expect(await textOf(save, 1)).toMatch(/^1\n00:00:00,000 --> 00:00:01,000\n/);
    expect(await textOf(save, 2)).toMatch(/^WEBVTT/);
    expect(await textOf(save, 3)).toMatch(/<marker start="750\/25s" duration="1\/25s" value="Lap 2"\/>/);
    expect(await textOf(save, 4)).toMatch(/<in>750<\/in>/);
    expect(await textOf(save, 5)).toMatch(/\|M:Lap 2 /);
  });

  it('reads the cut, the offset and the source timecode into the file', async () => {
    const timecode = { startFrame: 25 * 3600, rate: { numerator: 25, denominator: 1 }, timebase: 25, dropFrame: false, source: 'timecode-track' as const };
    const { save } = setup({ video: { ...video, timecode }, trim: { startSeconds: 10, endSeconds: 20 }, offsetSeconds: 5 });
    await userEvent.click(button('Per-frame CSV'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    const lines = (await textOf(save)).replace(/^\uFEFF/, '').split('\r\n');
    expect(lines).toHaveLength(10 * 25 + 2);
    // Video second 10 shows activity second 5: distance 250 m (50 m a second), speed 5.
    expect(lines[1]).toBe('1,0,10,01:00:10:00,5,250,120');
  });

  it('downloads one mgJSON file under 3 hours', async () => {
    const { save } = setup();
    await userEvent.click(button('After Effects data (mgJSON)'));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]![1]).toBe('GH010042.mgjson');
    expect(JSON.parse(await textOf(save)).version).toBe('MGJSON2.0.0');
  });

  it('downloads a ZIP of parts beyond 3 hours', async () => {
    const long: OverlayVideo = { ...video, timing: { ...video.timing!, durationSeconds: 10850, frameIntervalSeconds: 1 } };
    const activity: Activity = makeActivity(Array.from({ length: 10851 }, (_, s) => ({ time: at(s), speedMetersPerSecond: 3 })));
    const { save } = setup({ video: long, activity, media: { ...media, durationSeconds: 10850 } });
    await userEvent.click(button('After Effects data (mgJSON)'));
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 10000 });
    expect(save.mock.calls[0]![1]).toBe('GH010042-mgjson.zip');
    const entries = readZip(new Uint8Array(await save.mock.calls[0]![0].arrayBuffer()));
    expect(entries.map((entry) => entry.name)).toEqual(['GH010042-part1-0h00m.mgjson', 'GH010042-part2-3h00m.mgjson']);
  }, 20000);

  it('says why a button is off: no figure chosen', async () => {
    setup();
    for (const name of ['Speed', 'Distance', 'Elevation', 'Heart rate']) {
      const box = screen.queryByRole('checkbox', { name });
      if (box && (box as HTMLInputElement).checked) await userEvent.click(box);
    }
    expect(button('Per-frame CSV')).toBeDisabled();
    expect(button('Captions (SRT)')).toBeDisabled();
    expect(button('Per-frame CSV')).toHaveAccessibleDescription('Choose at least one figure.');
    // Markers do not depend on the figures.
    expect(button('Markers for Resolve (EDL)')).toBeEnabled();
  });

  it('says why the marker formats are off when the cut holds no lap or split', () => {
    // 18 s to 25 s of the video: the laps start at 0 and 30 s, the splits fall every 20 s (1 km at 50 m/s).
    setup({ trim: { startSeconds: 21, endSeconds: 29 } });
    for (const name of [/FCPXML/, /Premiere/, /EDL/]) {
      expect(button(name)).toBeDisabled();
      expect(button(name)).toHaveAccessibleDescription('This activity has no laps or distance splits inside the cut.');
    }
  });

  it('shows nothing without a video length', () => {
    setup({ video: { file: video.file }, media: undefined });
    expect(screen.queryByRole('region', { name: 'Data for editors' })).toBeNull();
  });

  it('disables positions for an activity with none', () => {
    const noRoute = makeActivity(Array.from({ length: 11 }, (_, s) => ({ time: at(s), speedMetersPerSecond: 3 })));
    setup({ activity: noRoute });
    expect(screen.getByRole('checkbox', { name: 'Include positions' })).toBeDisabled();
    expect(screen.getByText('This activity has no positions.')).toBeInTheDocument();
  });

  it('shows what went wrong when a file cannot be saved', async () => {
    const { save } = setup({ save: () => { throw new Error('Disk full'); } });
    void save;
    await userEvent.click(button('Per-frame CSV'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Disk full');
  });
});
