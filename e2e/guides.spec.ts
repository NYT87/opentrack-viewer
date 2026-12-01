import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { widestGpx } from './helpers/overlayFixtures';

/**
 * AV-1035. The editor guides in a real browser: the routes render, and the links in the export
 * and data panels lead to a guide that renders.
 */
const FIXTURE_DIR = join(process.cwd(), 'src/test/fixtures');

test('the guides index and every guide render, linked from the footer', async ({ page }) => {
  await page.goto('./#/viewer');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Guides for video editors' }).click();
  await expect(page.getByRole('heading', { name: 'Guides for video editors' })).toBeVisible();
  for (const name of ['Premiere Pro', 'After Effects', 'Final Cut Pro', 'DaVinci Resolve']) {
    await page.getByRole('main').getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 2, name: `Bringing the overlay into ${name}` })).toBeVisible();
    await expect(page.getByText(`have not yet been checked in ${name}`)).toBeVisible();
    await page.getByRole('link', { name: 'All guides' }).click();
  }
});

test('the export panel and the data panel link to guides that render', async ({ page }, testInfo) => {
  const gpx = join(testInfo.outputDir, 'ride.gpx');
  mkdirSync(testInfo.outputDir, { recursive: true });
  writeFileSync(gpx, widestGpx());
  await page.goto('./#/overlays');
  await page.getByTestId('overlay-file-input').setInputFiles(join(FIXTURE_DIR, 'hero8.mp4'));
  await expect(page.getByRole('group', { name: 'Video', exact: true })).toContainText('hero8.mp4', { timeout: 30_000 });
  await page.getByTestId('overlay-file-input').setInputFiles(gpx);
  const exportPanel = page.getByRole('region', { name: 'Export overlay' });
  await expect(exportPanel.getByRole('combobox', { name: 'For' })).toBeVisible({ timeout: 30_000 });

  await exportPanel.getByRole('combobox', { name: 'For' }).selectOption({ label: 'DaVinci Resolve' });
  const href = await exportPanel.getByRole('link', { name: /^Guide for DaVinci Resolve/ }).getAttribute('href');
  expect(href).toBe('#/guides/davinci-resolve');
  const dataLink = page.getByRole('region', { name: 'Data for editors' }).getByRole('link', { name: /^Guides for video editors/ });
  expect(await dataLink.getAttribute('href')).toBe('#/guides');
  await page.goto(`./${href}`);
  await expect(page.getByRole('heading', { level: 2, name: 'Bringing the overlay into DaVinci Resolve' })).toBeVisible();
  await expect(page).toHaveTitle(/DaVinci Resolve/);
});
