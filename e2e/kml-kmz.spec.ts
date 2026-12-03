import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** AV-1501 (TD-116). A KMZ dropped on the KML layers page opens as its KML, named after the KMZ. */
const fixture = (name: string) => readFileSync(new URL(`../src/test/fixtures/${name}`, import.meta.url));

test('opens a KMZ with other files, reads its layers, and refuses a damaged one', async ({ page }) => {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles([
    { name: 'route.kmz', mimeType: 'application/vnd.google-earth.kmz', buffer: fixture('route-linestring.kmz') },
    { name: 'plain.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: fixture('route-linestring.kml') },
    { name: 'broken.kmz', mimeType: 'application/vnd.google-earth.kmz', buffer: Buffer.alloc(64) },
  ]);

  await expect(page.getByRole('button', { name: /^Save route\.kmz .* as KML$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Save plain\.kml .* as KML$/ })).toBeVisible();
  const notes = page.getByRole('status', { name: 'Notes' });
  await expect(notes).toContainText('route.kmz: its other files (images, icons, other KMLs) are not kept; it is saved as KML.');
  await expect(notes).toContainText('broken.kmz could not be read: the archive is damaged or not a KMZ');

  // The layer of the KMZ's KML is listed with its items, as the plain KML's is.
  await page.getByRole('button', { name: 'Items of Synthetic KML document' }).first().click();
  await expect(page.getByText('Riverside loop').first()).toBeVisible();

  // Saving stays KML, named after the archive without its extension.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Save route\.kmz .* as KML$/ }).click();
  expect((await download).suggestedFilename()).toBe('route.kml');
});
