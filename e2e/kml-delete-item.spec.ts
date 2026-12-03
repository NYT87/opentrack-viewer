import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/** AV-1502 (TD-117). Delete a point and a line from opened layers, then save the KML without them. */
test('deletes a point and a line of a KML file and saves it without them', async ({ page }, testInfo) => {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles('src/test/fixtures/multi-segment.kml');
  await page.getByRole('button', { name: 'Items of Legs' }).click();
  await page.getByRole('button', { name: 'Items of Three-part route' }).click();

  await page.getByRole('button', { name: 'Delete Café' }).click();
  await expect(page.getByRole('checkbox', { name: 'Tick Café' })).toHaveCount(0);
  // Its layer had only that item, so it went too.
  await expect(page.getByRole('textbox', { name: 'Layer name' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Delete Leg one' }).click();
  await expect(page.getByRole('button', { name: 'Delete Leg two, both banks' })).toBeFocused();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Save multi-segment\.kml .* as KML$/ }).click();
  const saved = await downloading;
  const path = testInfo.outputPath(saved.suggestedFilename());
  await saved.saveAs(path);
  const xml = readFileSync(path, 'utf-8');
  expect(xml).toContain('Leg two, both banks');
  expect(xml).not.toContain('Leg one');
  expect(xml).not.toContain('Café');
});
