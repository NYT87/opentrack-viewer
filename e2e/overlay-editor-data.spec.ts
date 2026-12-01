import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { HERO8_START } from './helpers/overlayFixtures';

/**
 * AV-1033. The data for editors, end to end in a real browser: each format is downloaded from the
 * panel with the real HERO8 clip and an activity that lines up with it and covers more than a
 * kilometre, and read back.
 */
const FIXTURE_DIR = join(process.cwd(), 'src/test/fixtures');

/** 21 seconds from the clip's start, 133 m a second: 1 km falls at 7.5 s, 2 km at 15 s. */
function fastGpx(): string {
  const start = Date.parse(HERO8_START);
  const points = Array.from({ length: 21 }, (_, i) => {
    const time = new Date(start + i * 1000).toISOString().replace('.000Z', 'Z');
    return `<trkpt lat="${(51.5 + i * 0.0012).toFixed(5)}" lon="0.00000"><ele>${100 + i}</ele><time>${time}</time>
      <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${120 + i}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk><name>Fast</name><type>cycling</type><trkseg>${points.join('')}</trkseg></trk>
</gpx>`;
}

async function openPanel(page: Page, outputDir: string) {
  mkdirSync(outputDir, { recursive: true });
  const gpx = join(outputDir, 'fast.gpx');
  writeFileSync(gpx, fastGpx());
  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles(join(FIXTURE_DIR, 'hero8.mp4'));
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toContainText('hero8.mp4', { timeout: 30_000 });
  await page.getByTestId('overlay-file-input').setInputFiles(gpx);
  return page.getByRole('region', { name: 'Data for editors' });
}

/** Clicks a format's button and returns what the browser downloaded. */
async function download(page: Page, name: string) {
  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name }).click()]);
  return { fileName: saved.suggestedFilename(), text: readFileSync((await saved.path())!, 'utf8') };
}

const wellFormed = (page: Page, text: string) =>
  page.evaluate((xml) => new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror').length === 0, text);

test('downloads each format of the data for editors, named after the video', async ({ page }, testInfo) => {
  const panel = await openPanel(page, testInfo.outputDir);
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('checkbox', { name: 'Include positions' })).not.toBeChecked();

  const csv = await download(page, 'Per-frame CSV');
  expect(csv.fileName).toBe('hero8-frames.csv');
  const lines = csv.text.trim().split('\r\n');
  expect(lines[0]).toMatch(/^frame,export_seconds,video_seconds,timecode,speed \(m\/s\)|^frame,export_seconds,video_seconds,timecode,distance \(m\)/);
  expect(lines[0]).not.toMatch(/latitude/);
  expect(lines.length).toBeGreaterThan(100);
  expect(lines[1]!.split(',')[0]).toBe('1');
  expect(lines[1]!.split(',')[3]).toBe('15:40:28:28');

  const json = await download(page, 'Per-frame JSON');
  expect(json.fileName).toBe('hero8-frames.json');
  const parsed = JSON.parse(json.text);
  expect(parsed.units.distance).toBe('m');
  expect(parsed.frames).toHaveLength(lines.length - 1);
  expect(parsed.frames[0].latitude).toBeUndefined();

  const mg = await download(page, 'After Effects data (mgJSON)');
  expect(mg.fileName).toBe('hero8.mgjson');
  const mgjson = JSON.parse(mg.text);
  expect(mgjson.version).toBe('MGJSON2.0.0');
  expect(mgjson.dataOutline.some((child: { displayName: string }) => child.displayName.startsWith('Latitude'))).toBe(false);
  expect(mgjson.dataDynamicSamples.length).toBeGreaterThan(0);

  const srt = await download(page, 'Captions (SRT)');
  expect(srt.fileName).toBe('hero8.srt');
  expect(srt.text).toMatch(/^1\n00:00:00,000 --> 00:00:01,000\n.+\n\n2\n/);
  const vtt = await download(page, 'Captions (WebVTT)');
  expect(vtt.fileName).toBe('hero8.vtt');
  expect(vtt.text).toMatch(/^WEBVTT\n\n00:00:00\.000 --> 00:00:01\.000\n/);

  const fcpxml = await download(page, 'Markers for Final Cut and Resolve (FCPXML)');
  expect(fcpxml.fileName).toBe('hero8-markers.fcpxml');
  expect(await wellFormed(page, fcpxml.text)).toBe(true);
  expect(fcpxml.text).toContain('value="1 km"');
  const xmeml = await download(page, 'Markers for Premiere (XML)');
  expect(xmeml.fileName).toBe('hero8-markers.xml');
  expect(await wellFormed(page, xmeml.text)).toBe(true);
  expect(xmeml.text).toContain('<name>1 km</name>');
  const edl = await download(page, 'Markers for Resolve (EDL)');
  expect(edl.fileName).toBe('hero8-markers.edl');
  expect(edl.text).toMatch(/^TITLE: hero8\nFCM: NON-DROP FRAME\n/);
  expect(edl.text).toMatch(/\|C:ResolveColorBlue \|M:1 km \|D:1/);
});

test('positions are written only after they are asked for', async ({ page }, testInfo) => {
  const panel = await openPanel(page, testInfo.outputDir);
  await panel.getByRole('checkbox', { name: 'Include positions' }).check();
  const csv = await download(page, 'Per-frame CSV');
  const lines = csv.text.trim().split('\r\n');
  expect(lines[0]).toMatch(/latitude \(degrees\),longitude \(degrees\)$/);
  expect(lines[1]).toMatch(/,51\.5,0$/);
});
