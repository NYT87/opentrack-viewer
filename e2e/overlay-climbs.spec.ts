import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { FIXTURE_DIR, HERO8_START, fetchBlobBytes } from './helpers/overlayFixtures';
import { decodePng, type DecodedPng } from './helpers/png';
import { readZip } from '../src/test/helpers/zipReader';

/**
 * AV-1036 (TD-108). The elevation profile's climbs in a real browser: a PNG frame exported from the
 * custom canvas over the HERO8 clip, read for the shading under the profile line (the accent colour,
 * translucent) and for the text beside the cursor, with the option on and then off.
 */

/** 21 points a second and 10 m apart, climbing 3 m each: one climb of 60 m over 200 m, the whole way. */
function climbingGpx(): string {
  const start = Date.parse(HERO8_START);
  const points = Array.from({ length: 21 }, (_, i) => {
    const time = new Date(start + i * 1000).toISOString().replace('.000Z', 'Z');
    return `<trkpt lat="${(51.5 + i * 0.00009).toFixed(5)}" lon="0.00000"><ele>${1000 + 3 * i}</ele><time>${time}</time></trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Climb</name><type>cycling</type><trkseg>${points.join('')}</trkseg></trk></gpx>`;
}

type Box = { x: number; y: number; width: number; height: number };

/** Pixels in `box` (fractions of the frame) that satisfy `test`. */
const count = (png: DecodedPng, box: Box, test: (r: number, g: number, b: number, a: number) => boolean) => {
  let found = 0;
  for (let y = Math.floor(box.y * png.height); y < Math.ceil((box.y + box.height) * png.height); y += 1) {
    for (let x = Math.floor(box.x * png.width); x < Math.ceil((box.x + box.width) * png.width); x += 1) {
      const i = (y * png.width + x) * 4;
      if (test(png.pixels[i]!, png.pixels[i + 1]!, png.pixels[i + 2]!, png.pixels[i + 3]!)) found += 1;
    }
  }
  return found;
};
/** The accent colour (#ff6a00) at 30 %, over whatever is under it: translucent and plainly orange. The cursor is opaque. */
const shaded = (r: number, _g: number, b: number, a: number) => a > 40 && a < 250 && r > 150 && r - b > 80;
const bright = (r: number, g: number, b: number, a: number) => a > 240 && r > 235 && g > 235 && b > 235;

async function exportedFrame(page: Page, exporter: Locator, previous?: string) {
  await exporter.getByRole('button', { name: previous ? 'Export again' : 'Export PNG sequence' }).click();
  const link = exporter.getByRole('link', { name: /overlay-\d+x\d+-10fps\.zip/ });
  await expect(link).toBeVisible({ timeout: 180_000 });
  if (previous) await expect(link).not.toHaveAttribute('href', previous);
  const href = (await link.getAttribute('href'))!;
  const entries = readZip(new Uint8Array(await fetchBlobBytes(page, href)));
  // Frame 51 of the sequence is 5 s in, a quarter of the way along a 20 s activity.
  return { png: decodePng(Buffer.from(entries[51]!.data)), href };
}

test('marks the climb on the elevation profile: the shading and the text are drawn in an exported frame, and gone with the option off', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  mkdirSync(testInfo.outputDir, { recursive: true });
  const gpx = join(testInfo.outputDir, 'climb.gpx');
  writeFileSync(gpx, climbingGpx());
  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles(join(FIXTURE_DIR, 'hero8.mp4'));
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toContainText('hero8.mp4', { timeout: 30_000 });
  await page.getByTestId('overlay-file-input').setInputFiles(gpx);
  await page.getByRole('radio', { name: 'A custom canvas over the video' }).check();
  const canvas = page.getByRole('region', { name: 'Custom canvas' });
  await expect(canvas).toBeVisible();

  await canvas.getByLabel('Add', { exact: true }).selectOption({ label: 'Elevation profile' });
  await canvas.getByRole('button', { name: 'Add to the canvas' }).click();
  const box = canvas.getByRole('checkbox', { name: 'Mark the climbs' });
  await expect(box).not.toBeChecked();

  const read = async (label: string) => Number(await canvas.getByLabel(label, { exact: true }).inputValue()) / 100;
  const profile: Box = { x: await read('From the left (%)'), y: await read('From the top (%)'), width: await read('Width (%)'), height: await read('Height (%)') };
  const exporter = canvas.getByRole('region', { name: 'Export overlay' });
  await exporter.getByLabel('Frame rate').selectOption('10');

  const plain = await exportedFrame(page, exporter);
  // Only the cursor's anti-aliased edge is orange and translucent without the option.
  const area = profile.width * plain.png.width * profile.height * plain.png.height;
  expect(count(plain.png, profile, shaded)).toBeLessThan(0.03 * area);

  await box.check();
  const marked = await exportedFrame(page, exporter, plain.href);
  // The climb is the whole line: the shading fills a good part of the box.
  expect(count(marked.png, profile, shaded)).toBeGreaterThan(0.15 * area);
  // The text sits at the top of the box beside the cursor, in the text colour: bright pixels the plain frame does not have there.
  const strip: Box = { ...profile, height: profile.height * 0.4 };
  expect(count(marked.png, strip, bright) - count(plain.png, strip, bright)).toBeGreaterThan(60);
  // And nothing of either outside the profile's box.
  const below: Box = { x: 0, y: Math.min(0.9, profile.y + profile.height + 0.05), width: 1, height: 0.1 };
  expect(count(marked.png, below, shaded)).toBe(0);
});
