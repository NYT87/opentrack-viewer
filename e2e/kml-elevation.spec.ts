import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { solidPng } from './helpers/png';

/**
 * AV-1503 / AV-1504. The KML layers page's elevation chart for the picked lines, and the hand-over of
 * those lines to the Route Builder, in a real browser.
 */
const FIXTURE_DIR = join(process.cwd(), 'src/test/fixtures');
const TWO_LINES = join(FIXTURE_DIR, 'elevation-two-lines.kml');
const ZEROS = join(FIXTURE_DIR, 'elevation-zeros.kml');

const figure = (profile: ReturnType<import('@playwright/test').Page['getByRole']>, label: string) =>
  profile.getByText(label, { exact: true }).locator('xpath=following-sibling::dd');

test('charts the picked lines, with figures and a cursor, and none without a pick', async ({ page }) => {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles(TWO_LINES);
  await expect(page.getByRole('region', { name: 'KML map' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Elevation profile' })).toHaveCount(0);

  await page.getByRole('checkbox', { name: /^Climb/ }).check();
  await page.getByRole('checkbox', { name: /^Ridge/ }).check();
  const profile = page.getByRole('region', { name: 'Elevation profile' });
  await expect(profile.getByTestId('elevation-chart-svg')).toBeVisible();
  await expect(figure(profile, 'Distance')).toHaveText('445 m');
  await expect(figure(profile, 'Climb')).toHaveText('70 m');
  await expect(figure(profile, 'Descent')).toHaveText('30 m');
  await expect(figure(profile, 'Highest')).toHaveText('160 m');
  await expect(figure(profile, 'Lowest')).toHaveText('100 m');
  await expect(profile.locator('.visually-hidden').first()).toContainText('climb 70 m');

  // The chart is a slider: the keyboard moves its cursor, and the pointer does too.
  const slider = profile.getByRole('slider', { name: 'Elevation chart' });
  await slider.focus();
  await page.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', /elevation 140 m/);
  await slider.hover({ position: { x: 5, y: 40 } });
  await expect(slider).toHaveAttribute('aria-valuetext', /elevation 100 m/);

  await page.getByRole('button', { name: 'Clear picks' }).click();
  await expect(page.getByRole('region', { name: 'Elevation profile' })).toHaveCount(0);
});

test('says the lines have no elevation when every altitude is 0', async ({ page }) => {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles(ZEROS);
  await page.getByRole('checkbox', { name: /^Flat/ }).check();
  await expect(page.getByText('These lines have no elevation')).toBeVisible();
  await expect(page.getByTestId('elevation-chart-svg')).toHaveCount(0);
});

test('opens two picked lines in the Route Builder as one route with its chart', async ({ page }) => {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles(TWO_LINES);
  await page.getByRole('checkbox', { name: /^Climb/ }).check();
  await page.getByRole('checkbox', { name: /^Ridge/ }).check();
  await page.getByRole('button', { name: 'Open in Route Builder' }).click();

  await expect(page).toHaveURL(/#\/route-builder$/);
  const track = page.getByRole('region', { name: 'Planned track' });
  await expect(track).toContainText('Climb and 1 more');
  await expect(track).toContainText('KML layers');
  await expect(track.getByText('Distance').locator('xpath=following-sibling::dd')).toHaveText('445 m');
  const profile = page.getByRole('region', { name: 'Elevation profile' });
  await expect(profile.getByTestId('elevation-chart-svg')).toBeVisible();
  await expect(figure(profile, 'Highest')).toHaveText('160 m');
});

test('asks before it touches a draft the Route Builder already holds', async ({ page }) => {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles(TWO_LINES);
  await page.getByRole('checkbox', { name: /^Climb/ }).check();
  await page.getByRole('button', { name: 'Open in Route Builder' }).click();
  const points = page.getByRole('region', { name: 'Planned track' }).getByText('Points', { exact: true }).locator('xpath=following-sibling::dd');
  await expect(points).toHaveText('3');

  // Back on the KML page, as it was left: pick the other line.
  await page.getByRole('button', { name: 'Back to KML layers' }).click();
  await page.getByRole('checkbox', { name: /^Climb/ }).uncheck();
  await page.getByRole('checkbox', { name: /^Ridge/ }).check();
  await page.getByRole('button', { name: 'Open in Route Builder' }).click();
  const dialog = page.getByRole('dialog', { name: 'Open in Route Builder' });
  await dialog.getByRole('button', { name: 'Add to the end of the draft' }).click();
  await expect(page).toHaveURL(/#\/route-builder$/);
  await expect(points).toHaveText('6');

  // Sent back, the route is a new track beside the two; closed, the page is empty.
  await page.getByRole('button', { name: /^Send to KML layers/ }).click();
  await expect(page).toHaveURL(/#\/kml-layers$/);
  await expect(page.getByRole('region', { name: 'Tracks' }).getByRole('checkbox')).toHaveCount(4);
  await page.getByRole('banner').getByRole('button', { name: 'Close KML' }).click();
  await page.getByRole('button', { name: 'Close and discard' }).click();
  await expect(page.getByRole('button', { name: /^Open KML, KMZ/ })).toBeVisible();
});

test('looks up the elevation of a track that has none on its way to the Route Builder', async ({ page }) => {
  // Terrarium: 128 · 256 + 100 − 32768 = 100 m everywhere.
  const asked: string[] = [];
  await page.route('https://elevation-tiles-prod.s3.amazonaws.com/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'image/png', body: solidPng(256, [128, 100, 0]), headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles(ZEROS);
  await page.getByRole('checkbox', { name: /^Flat/ }).check();
  await page.getByRole('button', { name: 'Open in Route Builder' }).click();
  await expect(page).toHaveURL(/#\/route-builder$/);
  await expect(page.getByText(/estimated from terrain tiles/)).toBeVisible();
  await expect(figure(page.getByRole('region', { name: 'Elevation profile' }), 'Highest')).toHaveText('100 m');
  expect(new Set(asked).size).toBe(asked.length);
  expect(asked.length).toBeLessThanOrEqual(2);
});
