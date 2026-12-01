import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { stubFonts } from '../test/helpers/fonts';
import userEvent from '@testing-library/user-event';
import { OverlayExportPanel } from './OverlayExportPanel';
import { OverlayExportError } from '../overlay/export/errors';
import { highestFittingFrameRate } from '../overlay/export/plan';
import type { ArchiveStorage } from '../overlay/export/protocol';
import type { ExportJob, ExportOutput } from '../overlay/export/client';
import { DEFAULT_SHAPE, DEFAULT_OVERLAY_STYLE as DEFAULT_OVERLAY_TEMPLATE_STYLE } from '../overlay/template';
import { DEFAULT_OVERLAY_CONTROLS, type OverlayControls } from '../overlay/presets';
import type { OverlayMedia, OverlayVideo } from '../state/overlayStore';
import { makeSourceTimecode } from '../overlay/timecode';
import { makeActivity } from '../test/helpers/activity';
import { usePersonalStore } from '../state/personalStore';
import { useMapVideoStore } from '../state/mapVideoStore';
import { canvasTemplate, newZonesComponent } from '../overlay/customCanvas';

const T0 = new Date('2024-01-01T10:00:00Z');
const at = (s: number) => new Date(T0.getTime() + s * 1000);

const activity = makeActivity(
  Array.from({ length: 11 }, (_, i) => ({
    time: at(i),
    lat: 10 + i * 0.001,
    lon: 20 + i * 0.001,
    distanceMeters: i * 10,
    speedMetersPerSecond: i,
  })),
);

const video: OverlayVideo = {
  file: new File(['x'], 'GH010042.mp4', { type: 'video/mp4' }),
  timing: { durationSeconds: 10, frameIntervalSeconds: 1 / 30 },
};
const media: OverlayMedia = { width: 1920, height: 1080, durationSeconds: 10 };

/**
 * A storage probe that has already answered — a thenable that calls back at
 * once — so a test sees the settled panel without waiting for a microtask. The
 * panel only ever calls `.then` on it.
 */
const syncProbe = (storage: ArchiveStorage) => () =>
  ({ then: (ok: (value: ArchiveStorage) => void) => ok(storage) }) as unknown as Promise<ArchiveStorage>;

/** A job the test settles by hand. */
function controlledJob() {
  let resolve!: (output: ExportOutput) => void;
  let reject!: (error: unknown) => void;
  const done = new Promise<ExportOutput>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const cancel = vi.fn();
  return { job: { cancel, done } satisfies ExportJob, resolve, reject, cancel };
}

function setup(props: Partial<React.ComponentProps<typeof OverlayExportPanel>> = {}) {
  const jobs: ReturnType<typeof controlledJob>[] = [];
  const progress: ((done: number, total: number) => void)[] = [];
  const start = vi.fn((_request: unknown, onProgress: (done: number, total: number) => void) => {
    const next = controlledJob();
    jobs.push(next);
    progress.push(onProgress);
    return next.job;
  });
  const utils = render(
    <OverlayExportPanel
      video={video}
      activity={activity}
      controls={DEFAULT_OVERLAY_CONTROLS}
      offsetSeconds={0}
      units="metric"
      media={media}
      start={start as never}
      support={{ supported: true }}
      probeStorage={syncProbe('opfs')}
      {...props}
    />,
  );
  return { ...utils, start, jobs, progress };
}

/**
 * A page that redraws on every report and hands the panel a new listener each
 * time, as a page with an inline callback does: the reports must settle.
 */
function Reporting({ panel }: { panel: (onFinishedChange: (finished: boolean) => void) => React.ReactNode }) {
  const [reports, setReports] = useState<boolean[]>([]);
  const [shown, setShown] = useState(true);
  return (
    <>
      {shown && panel((finished) => setReports((current) => [...current, finished]))}
      <output data-testid="reports">{reports.join(',')}</output>
      <button type="button" onClick={() => setShown(false)}>
        Take the panel away
      </button>
    </>
  );
}

const panel = () => screen.getByRole('region', { name: 'Export overlay' });

beforeEach(() => {
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:zip'), revokeObjectURL: vi.fn() }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('the export panel (AV-1006)', () => {
  it('says what will be made, and that nothing is uploaded', () => {
    setup();
    expect(panel()).toHaveTextContent(/transparent where nothing is drawn/);
    expect(panel()).toHaveTextContent(/one PNG per frame in a ZIP/);
    expect(panel()).toHaveTextContent(/Your video is not changed/);
    expect(panel()).toHaveTextContent(/nothing is uploaded/i);
  });

  it("starts at the video's own frame rate and size, and shows the plan", () => {
    setup();
    expect(within(panel()).getByLabelText('Frame rate')).toHaveValue('30');
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/300 frames, 1920 × 1080, 0:10 long/);
  });

  it('picks the offered frame rate nearest the video\'s', () => {
    setup({ video: { ...video, timing: { durationSeconds: 10, frameIntervalSeconds: 1 / 24.9 } } });
    expect(within(panel()).getByLabelText('Frame rate')).toHaveValue('25');
  });

  it('offers the NTSC rates, and starts a 29.97 fps clip at 29.97, not at a drifting 30 (TD-059)', () => {
    setup({ video: { ...video, timing: { durationSeconds: 10, frameIntervalSeconds: 1001 / 30000 } } });
    const select = within(panel()).getByLabelText('Frame rate') as HTMLSelectElement;
    expect(select.selectedOptions[0]!.textContent).toBe('29.97 fps');
    expect([...select.options].map((option) => option.textContent)).toEqual(
      expect.arrayContaining(['23.976 fps', '29.97 fps', '59.94 fps']),
    );
    // Ten seconds at 30000/1001 is 300 frames, rounded up.
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/300 frames/);
  });

  it('re-plans when the frame rate or size changes', async () => {
    setup();
    await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), '60');
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/600 frames/);
    await userEvent.selectOptions(within(panel()).getByLabelText('Picture size'), '2160');
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/3840 × 2160/);
  });

  it('offers the video\'s own size first, and not twice', () => {
    setup();
    const sizes = within(within(panel()).getByLabelText('Picture size')).getAllByRole('option');
    expect(sizes.map((option) => option.textContent)).toEqual([
      'Same as the video (1920 × 1080)',
      '720p (1280 × 720)',
      '2160p (3840 × 2160)',
    ]);
  });

  it('exports with exactly what the preview shows: template, offset, units, clock', async () => {
    const controls: OverlayControls = { ...DEFAULT_OVERLAY_CONTROLS, presetId: 'compact-hud' };
    const { start } = setup({ controls, offsetSeconds: 1.5, units: 'imperial' });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));

    expect(start).toHaveBeenCalledTimes(1);
    const request = start.mock.calls[0]![0] as Record<string, unknown> & {
      template: { name: string; components: { id: string }[] };
    };
    expect(request).toMatchObject({
      width: 1920,
      height: 1080,
      fps: 30,
      frameCount: 300,
      videoDurationSeconds: 10,
      offsetSeconds: 1.5,
      units: 'imperial',
      activity,
    });
    expect(request.template.name).toBe('Compact HUD');
    expect(request.template.components.map((component) => component.id)).toEqual([
      'speed',
      'distance',
      'elapsed',
    ]);
  });

  it('exports with the video speed the preview shows, and none for real time (AV-1027)', async () => {
    const { start } = setup({ videoWarp: { kind: 'factor', factor: 4 } });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).toMatchObject({ videoWarp: { kind: 'factor', factor: 4 } });
    cleanup();
    const real = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(real.start.mock.calls[0]![0]).not.toHaveProperty('videoWarp');
  });

  it('exports only the part of the video kept, from its start (TD-081)', async () => {
    const { start } = setup({ trim: { startSeconds: 2, endSeconds: 6.5 } });
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/135 frames, 1920 × 1080, 0:05 long, from 0:02 to 0:07 of the video/);
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).toMatchObject({ frameCount: 135, trimStartSeconds: 2, videoDurationSeconds: 10 });
  });

  it('blocks a cut the activity covers none of, though it covers the rest of the video (TD-081)', () => {
    // The activity starts 5 s into the video; the cut keeps only the first 4 s.
    setup({ offsetSeconds: 5, trim: { startSeconds: 0, endSeconds: 4 } });
    expect(within(panel()).getByText(/covers none of the part of the video exported, so nothing would be drawn\. Change where the video starts, or its cut, in Sync\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeDisabled();
  });

  it('lets a cut the activity reaches be exported', () => {
    setup({ offsetSeconds: 5, trim: { startSeconds: 3, endSeconds: 8 } });
    expect(within(panel()).queryByText(/covers none/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  it('shows progress, and stops on request without saving anything', async () => {
    const { jobs, progress } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    act(() => progress[0]!(120, 300));

    expect(screen.getByText('Frame 120 of 300')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Export progress' })).toHaveAttribute('value', '120');
    // The settings are fixed while it runs.
    expect(within(panel()).getByLabelText('Frame rate')).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Stop export' }));
    expect(jobs[0]!.cancel).toHaveBeenCalled();
    await act(async () => jobs[0]!.reject(new OverlayExportError('cancelled', 'The export was stopped.')));

    expect(screen.getByRole('status')).toHaveTextContent('Export stopped. Nothing was saved.');
    expect(screen.queryByRole('link', { name: /\.zip|\.mov|\.webm/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  it('offers the finished archive as a download named for the video and its settings', async () => {
    const { jobs } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    const dispose = vi.fn(async () => undefined);
    await act(async () =>
      jobs[0]!.resolve({ file: new Blob(['zip']), bytes: 12_000_000, frameCount: 300, dispose }),
    );

    const link = screen.getByRole('link', { name: /GH010042-overlay-1920x1080-30fps\.zip/ });
    expect(link).toHaveAttribute('href', 'blob:zip');
    expect(link).toHaveAttribute('download', 'GH010042-overlay-1920x1080-30fps.zip');
    expect(screen.getByRole('status')).toHaveTextContent('Done: 300 frames, 12 MB.');
  });

  it('frees the stored archive when a new export replaces it, and when the page is left', async () => {
    const { jobs, unmount } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    const first = vi.fn(async () => undefined);
    await act(async () => jobs[0]!.resolve({ file: new Blob(['a']), bytes: 1, frameCount: 300, dispose: first }));

    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(first).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:zip');

    const second = vi.fn(async () => undefined);
    await act(async () => jobs[1]!.resolve({ file: new Blob(['b']), bytes: 1, frameCount: 300, dispose: second }));
    unmount();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stops a running export when the page is left', async () => {
    const { jobs, unmount } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    unmount();
    expect(jobs[0]!.cancel).toHaveBeenCalled();
  });

  it('recovers when the export cannot even be started, instead of staying "running"', async () => {
    const { start } = setup();
    start.mockImplementationOnce(() => {
      throw new Error('Worker blocked by policy');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Worker blocked by policy');
    expect(screen.queryByRole('button', { name: 'Stop export' })).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(panel()).getByLabelText('Frame rate')).toBeEnabled();

    // And it can be tried again.
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Stop export' })).toBeInTheDocument();
  });

  it('shows why an export failed', async () => {
    const { jobs } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await act(async () =>
      jobs[0]!.reject(new OverlayExportError('storage_failed', 'Not enough free space.')),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Not enough free space.');
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  it('explains an unsupported browser and offers no export', () => {
    setup({ support: { supported: false, reason: 'This browser cannot draw images in the background.' } });
    expect(screen.getByRole('alert')).toHaveTextContent('cannot draw images in the background');
    expect(screen.queryByRole('button', { name: 'Export PNG sequence' })).not.toBeInTheDocument();
  });

  it('waits for the video to say how big and how long it is', () => {
    setup({ media: undefined, video: { ...video, timing: undefined } });
    expect(screen.getByRole('status')).toHaveTextContent(/Waiting for the video to load/);
    expect(screen.queryByRole('button', { name: 'Export PNG sequence' })).not.toBeInTheDocument();
  });

  it('takes the length from the video element when the container stated none', () => {
    setup({ video: { ...video, timing: undefined }, media: { ...media, durationSeconds: 4 } });
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/120 frames/);
  });

  it('refuses what a ZIP cannot hold, and offers the frame rate that fits', async () => {
    const long: OverlayMedia = { width: 3840, height: 2160, durationSeconds: 600 };
    const fits = highestFittingFrameRate({ videoDurationSeconds: 600, width: 3840, height: 2160 })!;
    setup({
      media: long,
      video: { ...video, timing: { durationSeconds: 600, frameIntervalSeconds: 1 / 60 } },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/more than one ZIP file can hold/);
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: `Use ${fits} fps` }));
    expect(within(panel()).getByLabelText('Frame rate')).toHaveValue(String(fits));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  it('plans against what this browser can store, before any frame is drawn', async () => {
    // The worker can only hold the archive in memory, up to 1 GB.
    const limit = 1_000_000_000;
    const long = { video: { ...video, timing: { durationSeconds: 600, frameIntervalSeconds: 1 / 30 } }, media: { width: 1920, height: 1080, durationSeconds: 600 } };
    const fits = highestFittingFrameRate({ videoDurationSeconds: 600, width: 1920, height: 1080, limitBytes: limit })!;
    const { start } = setup({ ...long, probeStorage: syncProbe('memory') });

    expect(screen.getByRole('alert')).toHaveTextContent(/This browser can store about 1\.0 GB of export/);
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeDisabled();
    expect(start).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: `Use ${fits} fps` }));
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  it('waits for the worker to say where it can store the export, and offers nothing before it does', async () => {
    let answer!: (storage: ArchiveStorage) => void;
    setup({ probeStorage: () => new Promise<ArchiveStorage>((resolve) => (answer = resolve)) });
    expect(screen.getByRole('status')).toHaveTextContent(/Checking how this browser can store the export/);
    expect(screen.queryByRole('button', { name: 'Export PNG sequence' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('export-plan')).not.toBeInTheDocument();

    await act(async () => answer('opfs'));
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
    expect(screen.queryByText(/Checking how this browser/)).not.toBeInTheDocument();
  });

  it('says so, and offers no export, when the export engine cannot be started at all', async () => {
    setup({
      probeStorage: () =>
        Promise.reject(new OverlayExportError('render_failed', 'The export engine could not be started: blocked.')),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('The export engine could not be started: blocked.');
    expect(screen.queryByRole('button', { name: 'Export PNG sequence' })).not.toBeInTheDocument();
  });

  it('does not probe a browser that cannot export', () => {
    const probeStorage = vi.fn(syncProbe('opfs'));
    setup({ probeStorage, support: { supported: false, reason: 'No worker.' } });
    expect(probeStorage).not.toHaveBeenCalled();
  });

  it('allows the same export where a file on disk can hold it', () => {
    setup({
      video: { ...video, timing: { durationSeconds: 600, frameIntervalSeconds: 1 / 30 } },
      media: { width: 1920, height: 1080, durationSeconds: 600 },
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  describe('a finished export that the page has moved on from', () => {
    const finish = async (utils: ReturnType<typeof setup>) => {
      await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
      await act(async () =>
        utils.jobs[0]!.resolve({ file: new Blob(['zip']), bytes: 1_000_000, frameCount: 300, dispose: async () => undefined }),
      );
    };
    const stale = () => screen.queryByText(/made with earlier settings/);
    const again = (utils: ReturnType<typeof setup>, props: Partial<React.ComponentProps<typeof OverlayExportPanel>>) =>
      utils.rerender(
        <OverlayExportPanel
          video={video}
          activity={activity}
          controls={DEFAULT_OVERLAY_CONTROLS}
          offsetSeconds={0}
          units="metric"
          media={media}
          start={utils.start as never}
          support={{ supported: true }}
          probeStorage={syncProbe('opfs')}
          {...props}
        />,
      );

    it('is not flagged while it still matches the preview', async () => {
      const utils = setup();
      await finish(utils);
      expect(screen.getByRole('link', { name: /\.zip|\.mov|\.webm/ })).toBeInTheDocument();
      expect(stale()).not.toBeInTheDocument();
    });

    it.each([
      ['the template', { controls: { ...DEFAULT_OVERLAY_CONTROLS, presetId: 'compact-hud' as const } }],
      ['a component', { controls: { ...DEFAULT_OVERLAY_CONTROLS, enabled: { speed: false } } }],
      ['the style', { controls: { ...DEFAULT_OVERLAY_CONTROLS, accentColor: '#00ff00' } }],
      ['the offset', { offsetSeconds: 2 }],
      ['the video speed', { videoWarp: { kind: 'factor' as const, factor: 4 } }],
      ['the units', { units: 'imperial' as const }],
    ])('is flagged when %s changes, and clears when it is put back', async (_name, change) => {
      const utils = setup();
      await finish(utils);
      again(utils, change);
      expect(stale()).toBeInTheDocument();
      // The file is still there to download if that is what the reader wants.
      expect(screen.getByRole('link', { name: /\.zip|\.mov|\.webm/ })).toBeInTheDocument();
      again(utils, {});
      expect(stale()).not.toBeInTheDocument();
    });

    it('is flagged when the frame rate or size changes', async () => {
      const utils = setup();
      await finish(utils);
      await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), '15');
      expect(stale()).toBeInTheDocument();
      await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), '30');
      expect(stale()).not.toBeInTheDocument();
      await userEvent.selectOptions(within(panel()).getByLabelText('Picture size'), '720');
      expect(stale()).toBeInTheDocument();
    });

    it('is flagged when the activity or the video is replaced', async () => {
      const utils = setup();
      await finish(utils);
      again(utils, { activity: makeActivity([...activity.points.map((point) => ({ ...point }))]) });
      expect(stale()).toBeInTheDocument();
      again(utils, {});
      again(utils, { video: { ...video, file: new File(['y'], 'other.mp4') } });
      expect(stale()).toBeInTheDocument();
    });
  });

  it('has nothing to export when every component is off', () => {
    const off = Object.fromEntries(
      ['speed', 'distance', 'elapsed', 'elevation', 'heartRate', 'route', 'progress'].map((key) => [key, false]),
    );
    setup({ controls: { ...DEFAULT_OVERLAY_CONTROLS, enabled: off } });
    expect(screen.getByRole('status')).toHaveTextContent(/nothing to export/);
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeDisabled();
  });

  it('draws nothing for an activity that cannot be lined up with the video', () => {
    const { container } = setup({ activity: makeActivity([{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }]) });
    expect(container).toBeEmptyDOMElement();
  });
});

describe('an export that would draw nothing (TD-059)', () => {
  it('waits, and says why, when the activity covers none of the video', () => {
    setup({ video: { ...video, timing: { durationSeconds: 10, frameIntervalSeconds: 1 / 30, start: new Date('2001-01-01T00:00:00Z') } } });
    expect(within(panel()).getByText(/covers none of this video, so nothing would be drawn/)).toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Export PNG sequence' })).toBeDisabled();
  });

  it('exports where the activity does not reach when there are shapes or texts for the whole activity, and says what is drawn', () => {
    setup({
      video: { ...video, timing: { durationSeconds: 10, frameIntervalSeconds: 1 / 30, start: new Date('2001-01-01T00:00:00Z') } },
      template: {
      version: 2,
      name: 'Card',
      style: DEFAULT_OVERLAY_TEMPLATE_STYLE,
      components: [{ id: 'card', type: 'shape', visible: true, rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 }, unitMode: 'auto', style: {}, shape: DEFAULT_SHAPE }],
    },
    });
    expect(within(panel()).queryByText(/so nothing would be drawn/)).not.toBeInTheDocument();
    expect(within(panel()).getByText(/only the shapes and texts for the whole activity are drawn/)).toBeInTheDocument();
    expect(within(panel()).getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });
});

describe('telling the page a file is finished (AV-1011)', () => {
  it('reports a finished archive once, to a page that redraws on every report, and that it is gone with the panel', async () => {
    const { start, jobs, unmount } = setup();
    unmount();
    render(
      <Reporting
        panel={(onFinishedChange) => (
          <OverlayExportPanel
            video={video}
            activity={activity}
            controls={DEFAULT_OVERLAY_CONTROLS}
            offsetSeconds={0}
            units="metric"
            media={media}
            start={start as never}
            support={{ supported: true }}
            probeStorage={syncProbe('opfs')}
            onFinishedChange={onFinishedChange}
          />
        )}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await act(async () => jobs[0]!.resolve({ file: new Blob(['zip']), bytes: 1, frameCount: 1, dispose: async () => undefined }));
    expect(screen.getByTestId('reports')).toHaveTextContent(/^false,true$/);
    await userEvent.click(screen.getByRole('button', { name: 'Take the panel away' }));
    expect(screen.getByTestId('reports')).toHaveTextContent(/^false,true,false$/);
  });
});

describe('a transparent MOV and the editor choice (AV-1034)', () => {
  const editor = () => within(panel()).getByRole('combobox', { name: 'For' });

  it('is a format of its own: sent as a movie, named .mov, with how to place it', async () => {
    const { start, jobs } = setup();
    await userEvent.click(within(panel()).getByRole('radio', { name: 'Transparent MOV (PNG frames)' }));
    await userEvent.click(within(panel()).getByRole('button', { name: 'Export transparent MOV' }));
    expect(start.mock.calls[0]![0]).toMatchObject({ container: 'mov' });
    await act(async () => {
      jobs[0]!.resolve({ file: new Blob(['mov']), bytes: 3, frameCount: 300, dispose: async () => undefined });
    });
    expect(screen.getByRole('link', { name: /GH010042-overlay-1920x1080-30fps\.mov/ })).toBeInTheDocument();
    expect(panel()).toHaveTextContent(/PNG frames with an alpha channel/);
  });

  it('says which format an editor set, and that a page it could not read is not its source', async () => {
    setup();
    await userEvent.selectOptions(editor(), 'Premiere Pro');
    expect(panel()).toHaveTextContent('Format set to PNG sequence (ZIP).');
    expect(screen.getByTestId('editor-why')).toHaveTextContent(/documentation could not be read; not yet checked in Premiere Pro/);
    await userEvent.selectOptions(editor(), 'Final Cut Pro');
    expect(panel()).toHaveTextContent('Format set to Transparent MOV (PNG frames).');
    expect(screen.getByTestId('editor-why')).toHaveTextContent(/From the editor’s documentation; not yet checked in Final Cut Pro/);
  });

  it('links the editor choice to that editor’s guide, and any editor to the index (AV-1035)', async () => {
    setup();
    expect(within(panel()).getByRole('link', { name: /^Guides for video editors/ })).toHaveAttribute('href', '#/guides');
    for (const [label, slug] of [
      ['Premiere Pro', 'premiere-pro'],
      ['After Effects', 'after-effects'],
      ['Final Cut Pro', 'final-cut-pro'],
      ['DaVinci Resolve', 'davinci-resolve'],
    ] as const) {
      await userEvent.selectOptions(editor(), label);
      expect(within(panel()).getByRole('link', { name: new RegExp(`^Guide for ${label}`) })).toHaveAttribute('href', `#/guides/${slug}`);
    }
  });

  it('turns source numbering off for a MOV and says when it holds no timecode track', async () => {
    setup({ video: { ...video, timecode: makeSourceTimecode({ startFrame: 10, rate: { numerator: 30, denominator: 1 }, timebase: 30, dropFrame: false, source: 'timecode-track' }) } });
    await userEvent.click(within(panel()).getByRole('radio', { name: 'Transparent MOV (PNG frames)' }));
    expect(within(panel()).queryByRole('checkbox', { name: /Number the frames/ })).toBeNull();
    expect(screen.getByTestId('timecode-note')).toHaveTextContent('written in the movie’s timecode track');
    await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), '10');
    expect(screen.getByTestId('timecode-note')).toHaveTextContent('The movie has no timecode track');
  });

  it('leaves the format alone for any editor, and picks the recorded one for the others', async () => {
    setup();
    expect(editor()).toHaveValue('any');
    expect(within(panel()).getByRole('radio', { name: 'PNG sequence (ZIP)' })).toBeChecked();
    await userEvent.selectOptions(editor(), 'Final Cut Pro');
    expect(within(panel()).getByRole('radio', { name: 'Transparent MOV (PNG frames)' })).toBeChecked();
    expect(screen.getByTestId('editor-why')).toHaveTextContent(/not yet checked in Final Cut Pro/);
    await userEvent.selectOptions(editor(), 'Premiere Pro');
    expect(within(panel()).getByRole('radio', { name: 'PNG sequence (ZIP)' })).toBeChecked();
    // The reader can still choose by hand.
    await userEvent.click(within(panel()).getByRole('radio', { name: 'Transparent MOV (PNG frames)' }));
    expect(within(panel()).getByRole('radio', { name: 'Transparent MOV (PNG frames)' })).toBeChecked();
  });
});

describe('a transparent WebM (AV-1012)', () => {
  /** A WebM probe that has already answered, like `syncProbe`. */
  const webmProbe = (supported: boolean) => () =>
    ({
      then: (ok: (value: { supported: boolean; reason?: string }) => void) =>
        ok(supported ? { supported } : { supported, reason: 'This browser cannot record a transparent video.' }),
    }) as unknown as Promise<{ supported: boolean }>;

  const webmSetup = (supported: boolean) => {
    const recordings: ReturnType<typeof controlledJob>[] = [];
    const startWebm = vi.fn(() => {
      const next = controlledJob();
      recordings.push(next);
      return next.job;
    });
    return { ...setup({ startWebm: startWebm as never, probeWebm: webmProbe(supported) }), startWebm, recordings };
  };

  it('is offered, with the reason, only where the browser keeps the transparency', () => {
    webmSetup(false);
    const choice = within(panel()).getByRole('radio', { name: /Transparent video \(WebM\)/ });
    expect(choice).toBeDisabled();
    expect(panel()).toHaveTextContent(/cannot record a transparent video/);
    expect(within(panel()).getByRole('radio', { name: 'PNG sequence (ZIP)' })).toBeChecked();
  });

  it('says it is recorded in real time, and records it rather than drawing frames', async () => {
    const { start, startWebm } = webmSetup(true);
    await userEvent.click(within(panel()).getByRole('radio', { name: /Transparent video \(WebM\)/ }));

    expect(screen.getByTestId('export-plan')).toHaveTextContent(/300 frames, 1920 × 1080, 0:10 long/);
    expect(screen.getByTestId('export-plan')).toHaveTextContent(/real time, so it takes 0:10: keep this tab open/);
    await userEvent.click(screen.getByRole('button', { name: 'Export transparent video' }));

    expect(start).not.toHaveBeenCalled();
    expect(startWebm).toHaveBeenCalledWith(
      expect.objectContaining({ width: 1920, height: 1080, fps: 30, frameCount: 300 }),
      expect.any(Function),
    );
    // The format cannot change under a recording.
    expect(within(panel()).getByRole('radio', { name: 'PNG sequence (ZIP)' })).toBeDisabled();
  });

  it('offers the finished video as a .webm, with how to place it and anything the reader should know', async () => {
    const { recordings } = webmSetup(true);
    await userEvent.click(within(panel()).getByRole('radio', { name: /Transparent video \(WebM\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Export transparent video' }));
    await act(async () =>
      recordings[0]!.resolve({
        file: new Blob(['webm']),
        bytes: 2_000_000,
        frameCount: 300,
        notes: ['The video’s length could not be written into it.'],
        dispose: async () => undefined,
      }),
    );

    expect(screen.getByRole('link', { name: /GH010042-overlay-1920x1080-30fps\.webm/ })).toHaveAttribute(
      'download',
      'GH010042-overlay-1920x1080-30fps.webm',
    );
    expect(panel()).toHaveTextContent(/VP9 with an alpha channel, at 30 fps/);
    expect(panel()).toHaveTextContent(/length could not be written into it/);
    expect(panel()).not.toHaveTextContent(/set the sequence to/);

    // Choosing the other format leaves this file standing, made with earlier settings.
    await userEvent.click(within(panel()).getByRole('radio', { name: 'PNG sequence (ZIP)' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/made with earlier settings/);
  });
});

describe('the reader’s figures go with the request (AV-1018, TD-086)', () => {
  const withZones = canvasTemplate([newZonesComponent(canvasTemplate([]), 'heartRate', { width: 1920, height: 1080 })]);
  const withoutZones = canvasTemplate([{ ...newZonesComponent(canvasTemplate([]), 'heartRate', { width: 1920, height: 1080 }), type: 'text', zones: undefined }]);
  beforeEach(() => usePersonalStore.getState().clear());
  afterEach(() => usePersonalStore.getState().clear());

  it('sends them with a PNG sequence that has zones in it, and with a WebM', async () => {
    usePersonalStore.getState().adopt({ maxHeartRate: 187, ftp: 260 });
    const { start } = setup({ template: withZones });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).toMatchObject({ personal: { maxHeartRate: 187, ftp: 260 } });
  });

  it('sends them with a transparent WebM too', async () => {
    usePersonalStore.getState().adopt({ maxHeartRate: 187 });
    const startWebm = vi.fn((_request: unknown, _onProgress: unknown) => controlledJob().job);
    setup({ template: withZones, startWebm: startWebm as never, probeWebm: (() => ({ then: (ok: (value: { supported: boolean }) => void) => ok({ supported: true }) })) as never });
    await userEvent.click(within(panel()).getByRole('radio', { name: /Transparent video \(WebM\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Export transparent video' }));
    expect(startWebm.mock.calls[0]![0]).toMatchObject({ personal: { maxHeartRate: 187 } });
  });

  it('sends none with an overlay that has no zones in it, however many the session holds', async () => {
    usePersonalStore.getState().adopt({ maxHeartRate: 187, ftp: 260 });
    const { start } = setup({ template: withoutZones });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).not.toHaveProperty('personal');
    expect(JSON.stringify(start.mock.calls[0]![0])).not.toMatch(/187|260/);
  });

  it('sends none when the reader has entered none', async () => {
    const { start } = setup({ template: withZones });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).not.toHaveProperty('personal');
  });
});

describe('a map in a route inset (AV-1023, TD-092)', () => {
  const withMap = (provider: 'openfreemap' | 'maptiler') =>
    canvasTemplate([
      {
        id: 'route',
        type: 'routeInset',
        visible: true,
        rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.4 },
        unitMode: 'auto',
        style: {},
        routeInset: { view: 'follow', zoom: 15, orientation: 'north', shape: 'square', border: { width: 0, color: '#ffffff' }, trail: 'all', ahead: 'shown', lineWidth: 0.03, map: { provider, style: provider === 'maptiler' ? 'satellite' : 'liberty' } },
      },
    ]);

  afterEach(() => useMapVideoStore.setState({ maptilerKey: '' }));

  it('says how many tiles from which provider before it starts, and the trim’s promise', async () => {
    setup({ template: withMap('openfreemap'), size: { width: 1280, height: 720 }, media: undefined });
    const tiles = await screen.findByTestId('inset-tiles');
    expect(tiles.textContent).toMatch(/asks OpenFreeMap for \d+ tiles?, each once/);
    expect(tiles.textContent).toContain('No privacy trim is set');
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
  });

  it('hands the page’s key to the export only when a map needs it, and the template as it is', async () => {
    const user = userEvent.setup();
    const { start } = setup({ template: withMap('openfreemap'), size: { width: 1280, height: 720 }, media: undefined });
    await user.click(await screen.findByRole('button', { name: 'Export PNG sequence' }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]).toHaveLength(3);
    expect((start.mock.calls[0] as unknown[])[2]).toMatchObject({ maptilerKey: '' });
  });

  it('says why a running export with a map waits: tiles still coming, or a hidden tab', async () => {
    const user = userEvent.setup();
    const { start } = setup({ template: withMap('openfreemap'), size: { width: 1280, height: 720 }, media: undefined });
    await user.click(await screen.findByRole('button', { name: 'Export PNG sequence' }));
    const onWaiting = ((start.mock.calls[0] as unknown[])[2] as { onWaiting: (waiting: 'tiles' | 'hidden' | undefined) => void }).onWaiting;
    act(() => onWaiting('tiles'));
    expect(screen.getByText('Waiting for map tiles…')).toBeInTheDocument();
    act(() => onWaiting('hidden'));
    expect(screen.getByText(/the tab is hidden, so the map cannot draw/)).toBeInTheDocument();
    act(() => onWaiting(undefined));
    expect(screen.queryByText(/Waiting/)).toBeNull();
  });

  it('shows the transparent video’s pre-load: the map’s tiles, N of M', async () => {
    useMapVideoStore.setState({ maptilerKey: 'k' });
    const user = userEvent.setup();
    const startWebm = vi.fn(() => controlledJob().job);
    setup({ template: withMap('openfreemap'), size: { width: 1280, height: 720 }, media: undefined, startWebm: startWebm as never, probeWebm: (async () => ({ supported: true })) as never });
    await user.click(await screen.findByRole('radio', { name: /Transparent video/ }));
    await user.click(screen.getByRole('button', { name: 'Export transparent video' }));
    const options = (startWebm.mock.calls[0] as unknown[])[3] as { onLoading: (done: number, total: number) => void };
    act(() => options.onLoading(5, 40));
    expect(screen.getByText('Loading the map’s tiles: 5 of 40')).toBeInTheDocument();
    act(() => options.onLoading(40, 40));
    expect(screen.queryByText(/Loading the map/)).toBeNull();
  });

  it('refuses a MapTiler map for the PNG sequence, with the reason, and offers the video instead', async () => {
    useMapVideoStore.setState({ maptilerKey: 'secret' });
    const { start } = setup({ template: withMap('maptiler'), size: { width: 1280, height: 720 }, media: undefined });
    expect(await screen.findByRole('alert')).toHaveTextContent('A MapTiler map cannot go into the PNG sequence');
    const button = screen.getByRole('button', { name: 'Export PNG sequence' });
    expect(button).toBeDisabled();
    expect(start).not.toHaveBeenCalled();
  });

  it('lets a MapTiler map into the transparent video, when its key is typed', async () => {
    useMapVideoStore.setState({ maptilerKey: 'secret' });
    const user = userEvent.setup();
    const startWebm = vi.fn(() => controlledJob().job);
    setup({
      template: withMap('maptiler'),
      size: { width: 1280, height: 720 },
      media: undefined,
      startWebm: startWebm as never,
      probeWebm: (async () => ({ supported: true })) as never,
    });
    await user.click(await screen.findByRole('radio', { name: /Transparent video/ }));
    await user.click(screen.getByRole('button', { name: 'Export transparent video' }));
    expect(startWebm).toHaveBeenCalledTimes(1);
    const args = startWebm.mock.calls[0] as unknown[];
    expect(args[2]).toBeUndefined();
    expect(args[3]).toMatchObject({ maptilerKey: 'secret' });
    expect(screen.getByText(/tiles are all loaded before the recording starts/)).toBeInTheDocument();
  });

  it('asks for the key, and does not export without it, for a MapTiler map in the video', async () => {
    const user = userEvent.setup();
    setup({ template: withMap('maptiler'), size: { width: 1280, height: 720 }, media: undefined, probeWebm: (async () => ({ supported: true })) as never });
    await user.click(await screen.findByRole('radio', { name: /Transparent video/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('no key has been typed');
    expect(screen.getByRole('button', { name: 'Export transparent video' })).toBeDisabled();
  });

  it('says nothing about maps for a layout without one, and passes no third argument', async () => {
    const user = userEvent.setup();
    const { start } = setup();
    expect(screen.queryByTestId('inset-tiles')).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]).toHaveLength(2);
  });
});

const sourceTimecode = {
  startFrame: 1800,
  rate: { numerator: 30000, denominator: 1001 },
  timebase: 30,
  dropFrame: true,
  source: 'timecode-track',
} as const;

const withTimecode = (timecode: OverlayVideo['timecode'] = sourceTimecode): OverlayVideo => ({
  ...video,
  timing: { durationSeconds: 10, frameIntervalSeconds: 1001 / 30000 },
  timecode,
});

describe('the source’s timecode (AV-1026, TD-095)', () => {
  it('says where the picture starts, and where that came from', () => {
    setup({ video: withTimecode() });
    expect(screen.getByTestId('timecode-note')).toHaveTextContent(
      "Timecode at the first frame: 00:01:00;02 (from the video's timecode track).",
    );
    expect(screen.getByTestId('timecode-note')).toHaveTextContent('Drop-frame');
  });

  it('says it is from the creation time when it is', () => {
    setup({ video: withTimecode({ ...sourceTimecode, dropFrame: false, source: 'creation-time' }) });
    expect(screen.getByTestId('timecode-note')).toHaveTextContent('(from the file\'s creation time)');
  });

  it('says the source has none, and offers no source numbering', () => {
    setup({ video });
    expect(screen.getByTestId('timecode-note')).toHaveTextContent('The source has no timecode.');
    const box = screen.getByRole('checkbox', { name: 'Number the frames by the source’s frames' });
    expect(box).toBeDisabled();
    expect(box).toHaveAccessibleDescription(/source has no timecode/);
  });

  it('adds the cut’s start to it, in whole source frames', () => {
    // 2 s is 59.94 frames: 60, so 1800 + 60 = 1860, which is 00:01:02;02 (the minute's first two labels are skipped).
    setup({ video: withTimecode(), trim: { startSeconds: 2, endSeconds: 6.5 } });
    expect(screen.getByTestId('timecode-note')).toHaveTextContent('Timecode at the first frame: 00:01:02;02');
  });

  it('sends the timecode of the first frame with the request, and no numbering unless asked', async () => {
    const { start } = setup({ video: withTimecode(), trim: { startSeconds: 2, endSeconds: 6.5 } });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    const request = start.mock.calls[0]![0] as { startTimecode: { startFrame: number }; numberFramesBySource?: boolean };
    expect(request.startTimecode.startFrame).toBe(1860);
    expect(request).not.toHaveProperty('numberFramesBySource');
  });

  it('numbers the frames by the source’s when asked, at the source’s frame rate', async () => {
    const { start } = setup({ video: withTimecode() });
    const box = screen.getByRole('checkbox', { name: 'Number the frames by the source’s frames' });
    expect(box).not.toBeChecked();
    expect(box).toBeEnabled();
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).toMatchObject({ numberFramesBySource: true });
  });

  it('refuses source numbering at another frame rate, with the reason, and sends none', async () => {
    const { start } = setup({ video: withTimecode() });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Number the frames by the source’s frames' }));
    await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), '30');
    const box = screen.getByRole('checkbox', { name: 'Number the frames by the source’s frames' });
    expect(box).toBeDisabled();
    expect(box).toHaveAccessibleDescription('Only at the source’s own frame rate, 29.97 fps.');
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start.mock.calls[0]![0]).not.toHaveProperty('numberFramesBySource');
  });

  it('does not switch itself back on after the rate went away and came back', async () => {
    setup({ video: withTimecode() });
    const name = 'Number the frames by the source’s frames';
    await userEvent.click(screen.getByRole('checkbox', { name }));
    await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), '30');
    await userEvent.selectOptions(within(panel()).getByLabelText('Frame rate'), String(30000 / 1001));
    expect(screen.getByRole('checkbox', { name })).not.toBeChecked();
  });

  it('marks a finished export stale when the numbering changes', async () => {
    const { jobs } = setup({ video: withTimecode() });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await act(async () => {
      jobs[0]!.resolve({ file: new File(['z'], 'a.zip'), bytes: 1, frameCount: 300, dispose: async () => undefined } as never);
    });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Number the frames by the source’s frames' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/made with earlier settings/);
  });

  it('says a WebM does not hold it, and offers no numbering there', async () => {
    const recordings = { then: (ok: (v: unknown) => void) => ok({ supported: true }) } as unknown as Promise<never>;
    setup({ video: withTimecode(), probeWebm: (() => recordings) as never });
    await userEvent.click(within(panel()).getByRole('radio', { name: /Transparent video \(WebM\)/ }));
    expect(screen.getByTestId('timecode-note')).toHaveTextContent(
      "A WebM has no timecode track, so this file does not hold it; the PNG sequence's metadata file does.",
    );
    expect(screen.queryByRole('checkbox', { name: /Number the frames/ })).toBeNull();
  });

  it('writes nothing about a clip with no video: no note, no option', () => {
    setup({ video: undefined, size: { width: 1280, height: 720 }, media: undefined });
    expect(screen.queryByTestId('timecode-note')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Number the frames/ })).toBeNull();
  });
});

describe('an image in the layout (AV-1030, TD-102)', () => {
  const PNG = `data:image/png;base64,${btoa('\x89PNG\r\n\x1a\n.....')}`;
  const withImage = (src: string) =>
    canvasTemplate([
      { id: 'logo', type: 'image', visible: true, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, unitMode: 'auto', style: {}, image: { src, fit: 'contain', opacity: 1, name: 'logo.png' } },
    ]);
  const bitmap = () => ({ width: 10, height: 10, close: vi.fn() }) as unknown as ImageBitmap;
  afterEach(() => vi.unstubAllGlobals());

  it('refuses to start while an image is broken, saying which and why, and starts nothing', async () => {
    const { start } = setup({ template: withImage('') });
    expect(screen.getByRole('button', { name: 'Export PNG sequence' })).toBeDisabled();
    expect(within(panel()).getByRole('alert').textContent).toMatch(/logo\.png cannot be drawn: .*missing.*Replace or remove it to export/);
    expect(start).not.toHaveBeenCalled();
  });

  it('decodes each image once when the export starts and hands the bitmaps to it', async () => {
    const made = bitmap();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => made));
    const { start } = setup({ template: withImage(PNG) });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![0]).toMatchObject({ images: { logo: made } });
  });

  it('says why when a picture will not decode, starts nothing, and lets go of the others', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('torn'); }));
    const { start } = setup({ template: withImage(PNG) });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await vi.waitFor(() => expect(within(panel()).getByText(/logo\.png: could not be read \(torn\)/)).toBeTruthy());
    expect(start).not.toHaveBeenCalled();
  });
});

describe('the layout’s font (AV-1031, TD-103)', () => {
  const withFont = (family: string) =>
    canvasTemplate([{ id: 'note', type: 'text', visible: true, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 }, unitMode: 'auto', style: { fontFamily: family }, source: { kind: 'metric', metric: 'speed' } }]);
  let fonts: ReturnType<typeof stubFonts>;
  beforeEach(() => {
    fonts = stubFonts();
  });
  afterEach(() => fonts.unstub());

  it('loads the bundled font and hands its bytes to the export, which registers them before drawing', async () => {
    const { start } = setup({ template: withFont('Oswald') });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    const request = start.mock.calls[0]![0] as { fonts: { family: string; weight: number; bytes: ArrayBuffer }[] };
    expect(request.fonts.map((face) => [face.family, face.weight])).toEqual([['Oswald', 400], ['Oswald', 700]]);
    expect(request.fonts[0]!.bytes.byteLength).toBeGreaterThan(0);
    // Only the app's own path was asked for.
    expect(fonts.requests).toEqual(['/fonts/oswald/oswald-latin-400-normal.woff2', '/fonts/oswald/oswald-latin-700-normal.woff2']);
  });

  it('stops with the reason before the export starts when the layout’s font is not loaded here', async () => {
    const { start } = setup({ template: withFont('Brand Sans') });
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    await vi.waitFor(() => expect(within(panel()).getByText('This layout uses Brand Sans, which is not loaded here.')).toBeTruthy());
    expect(start).not.toHaveBeenCalled();
  });

  it('asks for no font, and starts at once, when the layout draws in the system font', async () => {
    const { start } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Export PNG sequence' }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![0]).not.toHaveProperty('fonts');
    expect(fonts.requests).toEqual([]);
  });
});
