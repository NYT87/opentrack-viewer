import { expect, test, type Page } from '@playwright/test';
import { fetchBlobBytes } from './helpers/overlayFixtures';
import { countPixelsNear, decodePng, type DecodedPng } from './helpers/png';
import { readZip } from '../src/test/helpers/zipReader';
import { circuitSamples, NORTH_LINE, T0 } from '../src/test/helpers/lapRoute';
import { TIMING_LINES_STORAGE_KEY } from '../src/domain/laps/savedLines';

/**
 * AV-1304 (TD-112). The motorsport layout in a real browser: a data log opened through the column step, its laps
 * from a line saved for the place, the layout started from, and the overlay exported as a PNG sequence. Frames are
 * decoded here, so the tachometer's red zone, the G plot's point and the delta bar are proved by their pixels, in
 * a lap that is quicker than the one before it and in one that has no best yet.
 */
const RED_ZONE = [0xdc, 0x26, 0x26] as [number, number, number];
const G_POINT = [0xff, 0x6a, 0x00] as [number, number, number];
const AHEAD = [0x4a, 0xde, 0x80] as [number, number, number];
const BEHIND = [0xf8, 0x71, 0x71] as [number, number, number];

/** Two laps of an 80 m circle, 40 then 44 m/s, with every channel the layout reads. */
function logCsv(): string {
  const samples = circuitSamples({ speeds: [40, 44] });
  const rows = samples.map((sample, i) => {
    const seconds = (sample.time - T0) / 1000;
    return [seconds.toFixed(1), sample.lat.toFixed(7), sample.lon.toFixed(7), ((i < 31 ? 40 : 44) * 3.6).toFixed(1), (4000 + (i % 40) * 100).toFixed(0), 3, 70, (i % 30 < 8 ? 20 : 0).toFixed(1), (0.8 * Math.sin(i / 10)).toFixed(2), (0.6 * Math.cos(i / 10)).toFixed(2)].join(',');
  });
  return ['Time (s),Latitude,Longitude,Speed (km/h),RPM,Gear,Throttle (%),Brake (bar),Lat G,Long G', ...rows].join('\n');
}

async function openWithLog(page: Page) {
  // A line saved for this place (TD-111): the overlay times by it with no drawing here.
  await page.addInitScript(
    ([key, start]) => localStorage.setItem(key, JSON.stringify([{ id: 'e2e', mode: 'circuit', start, sectors: [], savedAt: 1 }])),
    [TIMING_LINES_STORAGE_KEY, NORTH_LINE] as const,
  );
  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles({ name: 'two-laps.csv', mimeType: 'text/csv', buffer: Buffer.from(logCsv()) });
  const dialog = page.getByRole('dialog', { name: 'Choose the columns' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Open' }).click();
  await page.getByRole('radio', { name: 'A custom video overlay, with no video' }).check();
  const canvas = page.getByRole('region', { name: 'Custom canvas' });
  await expect(canvas).toBeVisible();
  return canvas;
}

test('draws the motorsport layout: the red zone, the G point and the delta bar read from exported frames', async ({ page }) => {
  const canvas = await openWithLog(page);
  // The page says where its laps come from.
  await expect(page.getByText('Laps from the lines saved for this place.')).toBeVisible();

  await canvas.getByLabel('Size', { exact: true }).selectOption('1280x720');
  await expect(canvas.getByRole('group', { name: /^Canvas preview, 1280 by 720 pixels/ })).toBeVisible();
  await canvas.getByLabel('Start from').selectOption({ label: 'Motorsport' });
  await canvas.getByRole('button', { name: 'Use this layout' }).click();

  const exporter = canvas.getByRole('region', { name: 'Export overlay' });
  await exporter.getByLabel('Frame rate').selectOption('10');
  await exporter.getByRole('button', { name: 'Export PNG sequence' }).click();
  const link = exporter.getByRole('link', { name: /overlay-1280x720-10fps\.zip/ });
  await expect(link).toBeVisible({ timeout: 180_000 });
  const frames = readZip(new Uint8Array(await fetchBlobBytes(page, (await link.getAttribute('href'))!))).slice(1);

  const frameAt = (seconds: number): DecodedPng => decodePng(Buffer.from(frames[Math.round(seconds * 10)]!.data));
  // Lap 1 runs 3.1 s to 15.7 s, lap 2 (quicker, so ahead of the best) to 27.1 s.
  const first = frameAt(10);
  const second = frameAt(22);

  // The tachometer's red zone, and the G plot's point, are drawn in both.
  for (const png of [first, second]) {
    expect(countPixelsNear(png, RED_ZONE, 12)).toBeGreaterThan(20);
    expect(countPixelsNear(png, G_POINT, 12)).toBeGreaterThan(20);
  }
  // The delta bar: nothing on the first lap, which has no best to be against; green on the second, which is ahead of it.
  expect(countPixelsNear(first, AHEAD, 12) + countPixelsNear(first, BEHIND, 12)).toBe(0);
  expect(countPixelsNear(second, AHEAD, 12)).toBeGreaterThan(100);
  expect(countPixelsNear(second, BEHIND, 12)).toBe(0);
  // A transparent frame where nothing is placed: the middle of the top edge.
  expect(second.pixels[(4 * second.width + 640) * 4 + 3]).toBe(0);
});
