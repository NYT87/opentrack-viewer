import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type Request } from '@playwright/test';
import { CLIP_PATH, RIDE_PATH, fetchBlobBytes, widestGpx } from './helpers/overlayFixtures';
import { decodePng } from './helpers/png';
import { readZip } from '../src/test/helpers/zipReader';

/**
 * AV-1006. The overlay-only export, end to end in a real browser: the worker,
 * the OffscreenCanvas, the origin-private file system and the download, with
 * the real HERO8 clip and an activity that lines up with it.
 */
const FIXTURE_DIR = join(process.cwd(), 'src/test/fixtures');

async function openWithFiles(page: Page, outputDir: string) {
  mkdirSync(outputDir, { recursive: true });
  const gpx = join(outputDir, 'ride.gpx');
  writeFileSync(gpx, widestGpx());

  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles(join(FIXTURE_DIR, 'hero8.mp4'));
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toContainText('hero8.mp4', {
    timeout: 30_000,
  });
  await page.getByTestId('overlay-file-input').setInputFiles(gpx);
  return page.getByRole('region', { name: 'Export overlay' });
}

/** The stored archives this origin still holds. */
const storedArchives = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      names.push(name);
    }
    return names.filter((name) => name.startsWith('overlay-export-'));
  });

test('exports a transparent PNG sequence of the overlay, drawn and stored on this device', async ({
  page,
}, testInfo) => {
  const requests: Request[] = [];
  page.on('request', (request) => requests.push(request));
  const panel = await openWithFiles(page, testInfo.outputDir);

  await panel.getByLabel('Frame rate').selectOption('10');
  // AV-1026. The HERO8 clip's own timecode track, said before the export starts.
  await expect(panel.getByTestId('timecode-note')).toContainText(
    "Timecode at the first frame: 15:40:28:28 (from the video's timecode track).",
  );
  // Source numbering is offered only at the source's own rate, which 10 fps is not.
  await expect(panel.getByRole('checkbox', { name: 'Number the frames by the source’s frames' })).toBeDisabled();
  const plan = (await panel.getByTestId('export-plan').textContent()) ?? '';
  const planned = /(\d+) frames, (\d+) × (\d+)/.exec(plan)!;
  const [frameCount, width, height] = [Number(planned[1]), Number(planned[2]), Number(planned[3])];
  expect(frameCount).toBeGreaterThan(100);

  await panel.getByRole('button', { name: 'Export PNG sequence' }).click();
  const link = panel.getByRole('link', { name: /overlay-\d+x\d+-10fps\.zip/ });
  await expect(link).toBeVisible({ timeout: 90_000 });
  await expect(link).toHaveAttribute('download', /^hero8-overlay-.*\.zip$/);

  // Fetch the archive the page is offering, exactly as the download would.
  const base64 = await page.evaluate(async (href) => {
    const bytes = new Uint8Array(await (await fetch(href)).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }, (await link.getAttribute('href'))!);
  const entries = readZip(new Uint8Array(Buffer.from(base64, 'base64')));

  // One metadata file, then one numbered frame per planned frame.
  expect(entries[0]!.name).toBe('overlay-export.json');
  const frames = entries.slice(1);
  expect(frames).toHaveLength(frameCount);
  expect(frames[0]!.name).toBe('frame_000001.png');
  expect(frames.at(-1)!.name).toBe(`frame_${String(frameCount).padStart(6, '0')}.png`);
  expect(entries.every((entry) => entry.method === 0)).toBe(true);

  // Dimensions and duration are what was planned, and stated for the editor.
  const metadata = JSON.parse(new TextDecoder().decode(entries[0]!.data));
  expect(metadata).toMatchObject({ format: 'png-sequence', transparent: true, width, height, frameRate: 10, frameCount });
  expect(Math.abs(metadata.durationSeconds - metadata.videoDurationSeconds)).toBeLessThan(1 / 10);
  expect(JSON.stringify(metadata)).not.toMatch(/hero8|\.mp4|\.gpx/);
  // AV-1026. The clip's timecode, as its own track states it: counter 1,692,868 at 29.97, non-drop.
  expect(metadata.timecode).toEqual({
    start: '15:40:28:28',
    startFrame: 1_692_868,
    frameRate: { numerator: 30000, denominator: 1001 },
    dropFrame: false,
    source: 'timecode-track',
  });
  expect(metadata.firstFrame).toBe('frame_000001.png');

  // Every frame is a PNG of the planned size.
  for (const frame of [frames[0]!, frames[frameCount >> 1]!, frames.at(-1)!]) {
    const view = new DataView(frame.data.buffer, frame.data.byteOffset);
    expect(view.getUint32(0)).toBe(0x89504e47);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([width, height]);
  }

  // Transparent where nothing is drawn, opaque-ish where something is.
  const first = decodePng(Buffer.from(frames[0]!.data));
  const alphaAt = (x: number, y: number) => first.pixels[(y * first.width + x) * 4 + 3]!;
  expect([alphaAt(0, 0), alphaAt(width - 1, 0), alphaAt(width >> 1, height >> 1)]).toEqual([0, 0, 0]);
  let drawn = 0;
  for (let i = 3; i < first.pixels.length; i += 4) if (first.pixels[i]! > 0) drawn += 1;
  expect(drawn).toBeGreaterThan(1000);
  expect(drawn).toBeLessThan((first.width * first.height) / 2);

  // The overlay moves with the video: a later frame is not the first one.
  expect(Buffer.from(frames[frameCount >> 1]!.data).equals(Buffer.from(frames[0]!.data))).toBe(false);

  // Nothing left the device. A blob: URL is a reference to bytes already in this tab.
  expect(
    requests
      .map((request) => request.url())
      .filter((url) => !url.startsWith('http://localhost:4173') && !url.startsWith('blob:')),
  ).toEqual([]);
  expect(requests.filter((request) => request.method() !== 'GET')).toEqual([]);

  // The stored archive goes when the reader moves on.
  expect(await storedArchives(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Start over' }).click();
  // A finished export is waiting, so Start over asks first (TD-059), with
  // focus on the safe answer rather than lost to the page.
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.getByRole('button', { name: 'Start over anyway' }).click();
  await expect.poll(() => storedArchives(page)).toEqual([]);
});

test('stops on request, keeps nothing, and can be started again', async ({ page }, testInfo) => {
  const panel = await openWithFiles(page, testInfo.outputDir);
  // The slowest settings offered, so the stop lands mid-export.
  await panel.getByLabel('Frame rate').selectOption('60');
  await panel.getByLabel('Picture size').selectOption('2160');

  await panel.getByRole('button', { name: 'Export PNG sequence' }).click();
  await expect(panel.getByText(/Frame [1-9]\d* of/)).toBeVisible({ timeout: 30_000 });
  await panel.getByRole('button', { name: 'Stop export' }).click();

  await expect(panel.getByRole('status')).toContainText('Export stopped. Nothing was saved.');
  await expect(panel.getByRole('link', { name: /\.(zip|mov|webm|mp4)/ })).toHaveCount(0);
  await expect.poll(() => storedArchives(page)).toEqual([]);
  await expect(panel.getByRole('button', { name: 'Export PNG sequence' })).toBeEnabled();
});

test('says so, and offers no export, in a browser without an offscreen canvas', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'OffscreenCanvas');
  });
  const panel = await openWithFiles(page, testInfo.outputDir);

  await expect(panel.getByRole('alert')).toContainText(/cannot draw and encode images/);
  await expect(panel.getByRole('button', { name: 'Export PNG sequence' })).toHaveCount(0);
  // The preview and its controls still work.
  await expect(page.getByRole('region', { name: 'Overlay controls' })).toBeVisible();
});

test('reports an export engine that cannot start, instead of waiting on it', async ({ page }, testInfo) => {
  // A page whose policy refuses workers: `Worker` exists, constructing one throws.
  await page.addInitScript(() => {
    window.Worker = class {
      constructor() {
        throw new Error('Worker blocked by policy');
      }
    } as unknown as typeof Worker;
  });
  const panel = await openWithFiles(page, testInfo.outputDir);

  await expect(panel.getByRole('alert')).toContainText('The export engine could not be started');
  await expect(panel.getByRole('alert')).toContainText('Worker blocked by policy');
  await expect(panel.getByRole('button', { name: 'Export PNG sequence' })).toHaveCount(0);
  await expect(panel.getByText(/Checking how this browser/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Overlay controls' })).toBeVisible();
});

test('exports a short overlay-only asset from the committed clip and ride, fast and exactly sized', async ({ page }) => {
  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles(CLIP_PATH);
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toContainText('overlay-test-clip.mp4', {
    timeout: 30_000,
  });
  await page.getByTestId('overlay-file-input').setInputFiles(RIDE_PATH);
  const panel = page.getByRole('region', { name: 'Export overlay' });
  await panel.getByLabel('Frame rate').selectOption('10');
  await expect(panel.getByTestId('export-plan')).toContainText('60 frames, 256 × 144');

  await panel.getByRole('button', { name: 'Export PNG sequence' }).click();
  const link = panel.getByRole('link', { name: /overlay-test-clip-overlay-256x144-10fps\.zip/ });
  await expect(link).toBeVisible({ timeout: 30_000 });

  const entries = readZip(new Uint8Array(await fetchBlobBytes(page, (await link.getAttribute('href'))!)));
  expect(entries).toHaveLength(61); // metadata + 6 s at 10 fps
  expect(JSON.parse(new TextDecoder().decode(entries[0]!.data))).toMatchObject({
    format: 'png-sequence',
    transparent: true,
    width: 256,
    height: 144,
    frameRate: 10,
    frameCount: 60,
    durationSeconds: 6,
    videoDurationSeconds: 6,
  });

  // Every frame is a 256×144 PNG; the first is transparent at the corners and drawn on somewhere.
  for (const frame of entries.slice(1)) {
    const view = new DataView(frame.data.buffer, frame.data.byteOffset);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([256, 144]);
  }
  const first = decodePng(Buffer.from(entries[1]!.data));
  const alpha = (x: number, y: number) => first.pixels[(y * first.width + x) * 4 + 3]!;
  expect([alpha(0, 0), alpha(255, 0), alpha(128, 72)]).toEqual([0, 0, 0]);
  let drawn = 0;
  for (let i = 3; i < first.pixels.length; i += 4) if (first.pixels[i]! > 0) drawn += 1;
  expect(drawn).toBeGreaterThan(100);
  // The overlay moves with the ride: the last frame is not the first.
  expect(Buffer.from(entries.at(-1)!.data).equals(Buffer.from(entries[1]!.data))).toBe(false);
});

test('exports only the part of the video kept, each frame as at that moment of the whole (TD-081)', async ({ page }) => {
  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles(CLIP_PATH);
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toContainText('overlay-test-clip.mp4', {
    timeout: 30_000,
  });
  await page.getByTestId('overlay-file-input').setInputFiles(RIDE_PATH);
  const panel = page.getByRole('region', { name: 'Export overlay' });
  await panel.getByLabel('Frame rate').selectOption('10');
  const exportZip = async (name: RegExp) => {
    await panel.getByRole('button', { name: /^Export PNG sequence|^Export again/ }).click();
    const link = panel.getByRole('link', { name });
    await expect(link).toBeVisible({ timeout: 30_000 });
    return readZip(new Uint8Array(await fetchBlobBytes(page, (await link.getAttribute('href'))!)));
  };
  const whole = await exportZip(/overlay-test-clip-overlay-256x144-10fps\.zip/);

  // From 2 s to 5 s, by the handles' keys.
  const start = page.getByRole('slider', { name: 'Export starts at' });
  await start.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const end = page.getByRole('slider', { name: 'Export ends at' });
  await end.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(panel.getByTestId('export-plan')).toContainText('30 frames, 256 × 144, 0:03 long, from 0:02 to 0:05 of the video');

  const part = await exportZip(/overlay-test-clip-overlay-256x144-10fps\.zip/);
  expect(part).toHaveLength(31);
  expect(JSON.parse(new TextDecoder().decode(part[0]!.data))).toMatchObject({ frameCount: 30, durationSeconds: 3, videoDurationSeconds: 6, videoStartSeconds: 2 });
  // The cut's first frame is the whole video's frame at 2 s, and its last the one at 4.9 s.
  expect(Buffer.from(part[1]!.data).equals(Buffer.from(whole[21]!.data))).toBe(true);
  expect(Buffer.from(part[30]!.data).equals(Buffer.from(whole[50]!.data))).toBe(true);
});

test('exports a transparent MOV of PNG frames that reads back with its alpha, timing and timecode (AV-1034)', async ({
  page,
}, testInfo) => {
  const panel = await openWithFiles(page, testInfo.outputDir);
  await panel.getByLabel('Frame rate').selectOption({ label: '29.97 fps' });
  await panel.getByLabel('For').selectOption({ label: 'Final Cut Pro' });
  await expect(panel.getByRole('radio', { name: 'Transparent MOV (PNG frames)' })).toBeChecked();
  const planned = /(\d+) frames, (\d+) × (\d+)/.exec((await panel.getByTestId('export-plan').textContent()) ?? '')!;
  const [frameCount, width, height] = [Number(planned[1]), Number(planned[2]), Number(planned[3])];

  await panel.getByRole('button', { name: 'Export transparent MOV' }).click();
  const link = panel.getByRole('link', { name: /overlay-\d+x\d+-29\.97fps\.mov/ });
  await expect(link).toBeVisible({ timeout: 90_000 });
  const bytes = new Uint8Array(await fetchBlobBytes(page, (await link.getAttribute('href'))!));

  const MP4Box = (await import('mp4box')).default;
  const file = MP4Box.createFile() as unknown as {
    onReady: (info: { tracks: { id: number; codec: string; nb_samples: number; timescale: number; duration: number }[] }) => void;
    appendBuffer(buffer: ArrayBuffer & { fileStart: number }): number;
    flush(): void;
    getTrackSamplesInfo(id: number): { offset: number; size: number }[];
  };
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer & { fileStart: number };
  buffer.fileStart = 0;
  let info!: Parameters<typeof file.onReady>[0];
  file.onReady = (ready) => (info = ready);
  file.appendBuffer(buffer);
  file.flush();

  const [picture, timecode] = info.tracks;
  expect(picture!.codec).toBe('png ');
  expect(picture!.nb_samples).toBe(frameCount);
  expect(picture!.duration / picture!.timescale).toBeCloseTo((frameCount * 1001) / 30000, 6);
  expect(timecode!.codec).toBe('tmcd');
  const [counter] = file.getTrackSamplesInfo(timecode!.id);
  // The HERO8 clip's own timecode, as the PNG sequence's metadata states it.
  expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(counter!.offset)).toBe(1_692_868);

  // A sample is a PNG of the planned size, clear where nothing is drawn and drawn somewhere.
  const samples = file.getTrackSamplesInfo(picture!.id);
  const first = decodePng(Buffer.from(bytes.subarray(samples[0]!.offset, samples[0]!.offset + samples[0]!.size)));
  expect([first.width, first.height]).toEqual([width, height]);
  expect(first.pixels[3]).toBe(0);
  expect(first.pixels[((height >> 1) * width + (width >> 1)) * 4 + 3]).toBe(0);
  let drawn = 0;
  for (let i = 3; i < first.pixels.length; i += 4) if (first.pixels[i]! > 0) drawn += 1;
  expect(drawn).toBeGreaterThan(1000);
  expect(drawn).toBeLessThan((width * height) / 2);
});
