import { expect, test, type Page } from '@playwright/test';
import { circuitSamples, NORTH_LINE, T0 } from '../src/test/helpers/lapRoute';
import { TIMING_LINES_STORAGE_KEY } from '../src/domain/laps/savedLines';

/**
 * AV-1305 (TD-113). Comparing two laps in the viewer: a data log opened through the column step, its laps timed by a
 * line saved for the place, the best lap against another, the charts' cursor, both markers by distance and by time, and a
 * second file timed by the same line (and one that never crosses it, refused).
 */
function logCsv(speeds: number[], lift = 0): Buffer {
  const rows = circuitSamples({ speeds }).map((sample, i) => {
    const seconds = (sample.time - T0) / 1000;
    return [seconds.toFixed(1), (sample.lat + lift).toFixed(7), sample.lon.toFixed(7), ((speeds[0]! + (i % 7)) * 3.6).toFixed(1), (60 + (i % 20)).toFixed(0), (i % 40 < 6 ? 25 : 0).toFixed(1)].join(',');
  });
  return Buffer.from(['Time (s),Latitude,Longitude,Speed (km/h),Throttle (%),Brake (bar)', ...rows].join('\n'));
}

async function openLog(page: Page, name: string, data: Buffer, input = 'file-input') {
  await page.getByTestId(input).setInputFiles({ name, mimeType: 'text/csv', buffer: data });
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
});

test('compares two laps: the choice, the legend, the shared cursor and the two markers', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Basemap tiles').uncheck();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await openLog(page, 'three-laps.csv', logCsv([20, 24, 22]));

  const timing = page.getByRole('region', { name: 'Lap timing' });
  await timing.getByRole('button', { name: 'Use', exact: true }).click();
  await expect(timing.getByRole('table')).toContainText('Lap 3');

  const compare = timing.getByRole('region', { name: 'Compare laps' });
  await compare.getByRole('button', { name: 'Compare laps' }).click();
  // The best lap (lap 2) against the last other lap (lap 3), named in words in the legend.
  await expect(compare.getByLabel('Reference')).toHaveValue('this:2');
  await expect(compare.getByLabel('Compared')).toHaveValue('this:3');
  const legend = page.getByRole('list', { name: 'Legend of the two laps' }).first();
  await expect(legend).toContainText('Reference: Lap 2 (best)');
  await expect(legend).toContainText('Compared: Lap 3');
  // The map, with the legend under it, shows both.
  await expect(page.getByRole('region', { name: 'Route map' }).getByRole('list', { name: 'Legend of the two laps' })).toBeVisible();

  // Speed, throttle, brake and the delta, each a slider the keys move, one cursor for all.
  for (const name of ['Speed', 'Throttle', 'Brake', 'Time delta']) await expect(compare.getByRole('region', { name: `${name} comparison chart` })).toBeVisible();
  await expect(compare.getByTestId('compare-zero-line')).toBeAttached();
  const speed = compare.getByTestId('compare-speed-chart-svg');
  await speed.focus();
  await page.keyboard.press('End');
  await expect(compare.getByTestId('compare-readout')).toContainText(/along the lap: Lap 2 \(best\) .*Lap 3 .*\(the compared lap is behind\)/);
  // The other charts follow the same cursor.
  await expect(compare.getByTestId('compare-delta-chart-svg')).toHaveAttribute('aria-valuenow', await speed.getAttribute('aria-valuenow') ?? '');

  // Markers go by time instead; the readout stays on the same distance.
  await compare.getByRole('radio', { name: 'By time' }).check();
  await expect(compare.getByRole('radio', { name: 'By distance' })).not.toBeChecked();
  await expect(compare.getByTestId('compare-readout')).toContainText('along the lap');

  // The compared lap can be changed, and the comparison closed.
  await compare.getByLabel('Compared').selectOption('this:1');
  await expect(legend).toContainText('Compared: Lap 1');
  await compare.getByRole('button', { name: 'Close' }).click();
  await expect(compare.getByRole('button', { name: 'Compare laps' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Legend of the two laps' })).toHaveCount(0);
});

test('compares a lap with a lap of another file timed by the same line, and refuses one that never crosses it', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Basemap tiles').uncheck();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await openLog(page, 'three-laps.csv', logCsv([20, 24, 22]));
  const timing = page.getByRole('region', { name: 'Lap timing' });
  await timing.getByRole('button', { name: 'Use', exact: true }).click();
  const compare = timing.getByRole('region', { name: 'Compare laps' });

  // A drive somewhere else never meets the line.
  await openLog(page, 'elsewhere.csv', logCsv([20, 20], 1), 'compare-session-input');
  await expect(compare.getByText('That session does not cross this start/finish line.')).toBeVisible();
  await expect(compare.getByText('Other session:')).toHaveCount(0);

  await openLog(page, 'other-day.csv', logCsv([26, 25]), 'compare-session-input');
  await expect(compare.getByText('other-day.csv', { exact: true })).toBeVisible();
  await compare.getByRole('button', { name: 'Compare laps' }).click();
  const group = compare.getByLabel('Compared').locator('optgroup[label="Other session: other-day.csv"]');
  await expect(group.locator('option')).toHaveCount(2);
  await compare.getByLabel('Compared').selectOption(await group.locator('option').first().getAttribute('value') ?? '');
  await expect(page.getByRole('list', { name: 'Legend of the two laps' }).first()).toContainText('of other-day.csv');
  await expect(compare.getByRole('region', { name: 'Time delta comparison chart' })).toBeVisible();

  // Removing it takes its laps and the comparison with them.
  await compare.getByRole('button', { name: /Remove other session/ }).click();
  await expect(compare.getByText('other-day.csv', { exact: true })).toHaveCount(0);
  await expect(compare.getByRole('button', { name: 'Compare laps' })).toBeVisible();
  // Nothing of the file was stored.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('other-day');
});
