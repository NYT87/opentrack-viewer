import { expect, test, type Page } from '@playwright/test';
import { circuitSamples, NORTH_LINE, T0 } from '../src/test/helpers/lapRoute';
import { TIMING_LINES_STORAGE_KEY } from '../src/domain/laps/savedLines';

/**
 * AV-1401 (TD-115). The Track session page: a data log opened on it, its laps timed by a line saved for the place, the lap table,
 * a lap picked, the charts along it with one cursor, *Colour by*, and the viewer's activity handed over and kept.
 */
function logCsv(speeds: number[]): Buffer {
  const rows = circuitSamples({ speeds }).map((sample, i) => {
    const seconds = (sample.time - T0) / 1000;
    return [seconds.toFixed(1), sample.lat.toFixed(7), sample.lon.toFixed(7), ((speeds[0]! + (i % 7)) * 3.6).toFixed(1), (4000 + (i % 50) * 40).toFixed(0), 2 + (i % 3), (60 + (i % 20)).toFixed(0), (i % 40 < 6 ? 25 : 0).toFixed(1)].join(',');
  });
  return Buffer.from(['Time (s),Latitude,Longitude,Speed (km/h),RPM,Gear,Throttle (%),Brake (bar)', ...rows].join('\n'));
}

/**
 * AV-1402. Three laps of a 800 m circle (a lap of 5 km, large enough that a corner is a real zoom for the map) at
 * 40 m/s with a 16 m/s corner a quarter and three quarters round each, the speed in km/h.
 */
const BIG_R = 800;
const BIG_LINE = { a: { lat: 40, lon: -3 }, b: { lat: 40.012, lon: -3 } };
function cornerLogCsv(): Buffer {
  const slowAt = (theta: number) => {
    const turn = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    return Math.abs(turn - Math.PI / 2) < 0.06 || Math.abs(turn - (3 * Math.PI) / 2) < 0.06 ? 16 : 40;
  };
  const rows: string[] = [];
  let theta = -0.2;
  for (let i = 0; theta <= 6 * Math.PI + 0.2; i += 1) {
    const lat = 40 + (BIG_R * Math.cos(theta)) / 111_320;
    const lon = -3 + (BIG_R * Math.sin(theta)) / (111_320 * Math.cos((40 * Math.PI) / 180));
    const speed = slowAt(theta);
    rows.push([(i / 10).toFixed(1), lat.toFixed(7), lon.toFixed(7), (speed * 3.6).toFixed(1), '4000', '2', '60', '0'].join(','));
    theta += speed / BIG_R / 10;
  }
  return Buffer.from(['Time (s),Latitude,Longitude,Speed (km/h),RPM,Gear,Throttle (%),Brake (bar)', ...rows].join('\n'));
}

async function openLog(page: Page, name: string, data: Buffer) {
  await page.getByTestId('file-input').setInputFiles({ name, mimeType: 'text/csv', buffer: data });
  const dialog = page.getByRole('dialog', { name: 'Choose the columns' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Open' }).click();
  await expect(dialog).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  // A line saved for this place (TD-111): offered once the log opens.
  await page.addInitScript(
    ([key, start]) => localStorage.setItem(key, JSON.stringify([{ id: 'e2e', mode: 'circuit', start, sectors: [], savedAt: 1 }])),
    [TIMING_LINES_STORAGE_KEY, NORTH_LINE] as const,
  );
  await page.goto('./#/viewer');
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Basemap tiles').uncheck();
  await page.getByRole('button', { name: 'Close settings' }).click();
});

test('opens a log to the lap table, picks a lap, and reads the channels along it with one cursor', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: /Tools/ }).click();
  await page.getByRole('menuitem', { name: 'Track session' }).click();
  await expect(page).toHaveURL(/#\/track-session$/);
  // The URL changes before the page does, and the viewer's file input would take the file.
  await expect(page.getByRole('heading', { name: 'Track session', level: 2 })).toBeVisible();
  await openLog(page, 'three-laps.csv', logCsv([20, 24, 22]));

  const timing = page.getByRole('region', { name: 'Lap timing' });
  await timing.getByRole('button', { name: 'Use', exact: true }).click();
  await expect(timing.getByRole('table')).toContainText('Lap 3');

  // The header: laps timed of all, the best lap and the precision.
  const header = page.getByRole('region', { name: 'Session', exact: true });
  await expect(header).toContainText('3 timed of 5');
  await expect(header).toContainText('Best lap');
  await expect(header).toContainText('±0.05 s at 10 Hz');

  // The best lap by default; picking one in the table moves the charts to it.
  const charts = page.getByRole('region', { name: 'Charts along the lap' });
  await expect(charts.getByRole('list', { name: 'Legend of the lap' })).toContainText('Lap 2 (best)');
  await timing.getByRole('button', { name: 'Highlight lap 3' }).click();
  await expect(charts.getByRole('list', { name: 'Legend of the lap' })).toContainText('Lap 3');
  for (const name of ['Speed', 'Throttle', 'Brake', 'RPM', 'Gear']) {
    await expect(charts.getByRole('region', { name: `${name} chart along the lap` })).toBeVisible();
  }
  // A log with no G channels has them derived from speed and heading, and says so.
  await expect(charts.getByRole('region', { name: 'Lateral G (derived) chart along the lap' })).toBeVisible();

  // One cursor for every chart.
  const rpm = charts.getByTestId('compare-rpm-chart-svg');
  await rpm.focus();
  await page.keyboard.press('End');
  await expect(charts.getByTestId('compare-readout')).toContainText(/along the lap: Lap 3 /);
  await expect(charts.getByTestId('compare-gear-chart-svg')).toHaveAttribute('aria-valuenow', (await rpm.getAttribute('aria-valuenow')) ?? '');
  await expect(charts.getByTestId('compare-cursor')).toHaveCount(await charts.getByRole('slider').count());

  // Colour by speed, with the range in words.
  await page.getByLabel('Colour by').selectOption('speed');
  await expect(page.getByTestId('colour-legend')).toContainText(/Speed, from \d+ km\/h \(blue, slow\) to \d+ km\/h \(red, fast\)/);
});

test('hands the viewer\'s activity over as a copy: the viewer keeps its own, and the page its own', async ({ page }) => {
  await openLog(page, 'viewer-file.csv', logCsv([20, 24, 22]));
  await page.getByRole('button', { name: 'Open as a track session' }).click();
  await expect(page).toHaveURL(/#\/track-session$/);
  await expect(page.getByRole('region', { name: 'Session', exact: true })).toContainText('viewer-file.csv');

  // Opening another file on the page does not replace the viewer's.
  await page.getByRole('button', { name: 'Close session' }).click();
  await openLog(page, 'track-file.csv', logCsv([21, 23]));
  await expect(page.getByRole('region', { name: 'Session', exact: true })).toContainText('track-file.csv');
  await page.getByRole('banner').getByRole('button', { name: /Tools/ }).click();
  await page.getByRole('menuitem', { name: 'File viewer' }).click();
  await expect(page).toHaveURL(/#\/viewer$/);
  await expect(page.getByRole('region', { name: 'Activity overview' })).toContainText('viewer-file.csv');
});

test('selects a corner: the map and the charts zoom to its stretch, and Whole lap brings the lap back (AV-1402)', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: /Tools/ }).click();
  await page.getByRole('menuitem', { name: 'Track session' }).click();
  await expect(page).toHaveURL(/#\/track-session$/);
  await expect(page.getByRole('heading', { name: 'Track session', level: 2 })).toBeVisible();
  await page.evaluate(
    ([key, start]) => localStorage.setItem(key, JSON.stringify([{ id: 'e2e-big', mode: 'circuit', start, sectors: [], savedAt: 2 }])),
    [TIMING_LINES_STORAGE_KEY, BIG_LINE] as const,
  );
  await openLog(page, 'corners.csv', cornerLogCsv());
  await page.getByRole('region', { name: 'Lap timing' }).getByRole('button', { name: 'Use', exact: true }).click();

  const corners = page.getByRole('region', { name: 'Corners' });
  await expect(corners.getByRole('button', { name: /^Corner \d+$/ })).toHaveCount(2);
  await expect(corners.getByRole('table')).toContainText('km/h');
  // The sector grid needs sector lines and there are none here; the G-G diagram is derived from speed and heading.
  await expect(page.getByRole('region', { name: 'Sector grid' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'G-G diagram' }).getByRole('heading', { name: 'G-G diagram (derived)' })).toBeVisible();

  const speed = page.getByTestId('compare-speed-chart-svg');
  const range = async (): Promise<[number, number]> => [Number(await speed.getAttribute('aria-valuemin')), Number(await speed.getAttribute('aria-valuemax'))];
  const [, lapLength] = await range();
  expect(lapLength).toBeGreaterThan(4500);
  // The map's scale bar is its zoom: it reads fewer metres to the pixel once the map is fitted to a corner.
  const scale = page.locator('.maplibregl-ctrl-scale');
  // (it starts at the whole world until the map has fitted the route)
  await expect(scale).toHaveText(/^\d+\s*(m|km)$/);
  // The fit to the route glides for half a second; read the zoom once it has.
  await page.waitForTimeout(800);
  // Metres per pixel of the scale bar: smaller is closer in.
  const metersPerPixel = async () => {
    const [, value, unit] = /^(\d+)\s*(m|km)$/.exec((await scale.textContent()) ?? '') ?? [];
    return (Number(value) * (unit === 'km' ? 1000 : 1)) / ((await scale.boundingBox())?.width ?? 1);
  };
  const whole = await metersPerPixel();

  await corners.getByRole('button', { name: 'Corner 2' }).click();
  await expect(corners.getByRole('button', { name: 'Corner 2' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await range())[1] - (await range())[0]).toBeLessThan(lapLength / 2);
  const [from, to] = await range();
  expect(from).toBeGreaterThan(lapLength / 2 - 400);
  expect(to).toBeLessThan(lapLength);
  await expect.poll(metersPerPixel).toBeLessThan(whole / 2);

  // The cursor works inside the stretch.
  await speed.focus();
  await page.keyboard.press('End');
  await expect(speed).toHaveAttribute('aria-valuenow', String(to));

  await corners.getByRole('button', { name: 'Whole lap' }).click();
  await expect(corners.getByRole('button', { name: 'Corner 2' })).toHaveAttribute('aria-pressed', 'false');
  await expect(speed).toHaveAttribute('aria-valuemin', '0');
  await expect(speed).toHaveAttribute('aria-valuemax', String(lapLength));
  await expect.poll(metersPerPixel).toBeGreaterThan(whole * 0.8);
});

test('hands the session to an overlay, a map video and an export, and keeps its own open (AV-1403)', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: /Tools/ }).click();
  await page.getByRole('menuitem', { name: 'Track session' }).click();
  await expect(page).toHaveURL(/#\/track-session$/);
  await expect(page.getByRole('heading', { name: 'Track session', level: 2 })).toBeVisible();
  await openLog(page, 'three-laps.csv', logCsv([20, 24, 22]));
  await page.getByRole('region', { name: 'Lap timing' }).getByRole('button', { name: 'Use', exact: true }).click();
  const links = page.getByRole('region', { name: 'Use this session' });
  await expect(links.getByRole('checkbox', { name: 'Only Lap 2 (best)' })).toBeVisible();
  const backToPage = async () => {
    await page.getByRole('banner').getByRole('button', { name: /Tools/ }).click();
    await page.getByRole('menuitem', { name: 'Track session' }).click();
    await expect(page.getByRole('region', { name: 'Session', exact: true })).toContainText('three-laps.csv');
    // Leaving the page lets its drawn lines go (the Lap timing box's own rule); the saved set is offered again.
    await page.getByRole('region', { name: 'Lap timing' }).getByRole('button', { name: 'Use', exact: true }).click();
  };

  // The best lap alone, as a GPX: only its points.
  await links.getByRole('radio', { name: 'Lap 2 (best)' }).check();
  await links.getByLabel('Format').selectOption('gpx');
  const download = page.waitForEvent('download');
  await links.getByRole('button', { name: /^(Convert|Rewrite)/ }).click();
  const text = await (await import('node:fs/promises')).readFile((await (await download).path())!, 'utf8');
  const points = text.match(/<trkpt/g)?.length ?? 0;
  expect(points).toBeGreaterThan(50);
  expect(points).toBeLessThan(logCsv([20, 24, 22]).toString().split('\n').length - 1);

  // The overlay: the canvas, in the Motorsport layout.
  await links.getByRole('button', { name: 'Make an overlay' }).click();
  await expect(page).toHaveURL(/#\/overlays$/);
  const canvas = page.getByRole('region', { name: 'Custom canvas' });
  await expect(canvas.getByRole('list', { name: 'Elements on the canvas' })).toBeVisible();
  await expect(canvas.getByLabel('Start from')).toHaveValue('motorsport');
  // The laps it times by are the page's, handed over with the session.
  await expect(page.getByText('Laps from your lines in the viewer')).toBeVisible();

  // The map video: the lap alone.
  await backToPage();
  await links.getByRole('checkbox', { name: 'Only Lap 2 (best)' }).check();
  await links.getByRole('button', { name: 'Make a map video' }).click();
  await expect(page).toHaveURL(/#\/map-video$/);
  await expect(page.getByText('From Track session')).toBeVisible();
});
