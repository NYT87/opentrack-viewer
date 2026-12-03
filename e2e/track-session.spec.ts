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
  await openLog(page, 'three-laps.csv', logCsv([20, 24, 22]));

  const timing = page.getByRole('region', { name: 'Lap timing' });
  await timing.getByRole('button', { name: 'Use', exact: true }).click();
  await expect(timing.getByRole('table')).toContainText('Lap 3');

  // The header: laps timed of all, the best lap and the precision.
  const header = page.getByRole('region', { name: 'Session' });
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
  await expect(page.getByRole('region', { name: 'Session' })).toContainText('viewer-file.csv');

  // Opening another file on the page does not replace the viewer's.
  await page.getByRole('button', { name: 'Close session' }).click();
  await openLog(page, 'track-file.csv', logCsv([21, 23]));
  await expect(page.getByRole('region', { name: 'Session' })).toContainText('track-file.csv');
  await page.getByRole('banner').getByRole('button', { name: /Tools/ }).click();
  await page.getByRole('menuitem', { name: 'File viewer' }).click();
  await expect(page).toHaveURL(/#\/viewer$/);
  await expect(page.getByRole('region', { name: 'Activity overview' })).toContainText('viewer-file.csv');
});
