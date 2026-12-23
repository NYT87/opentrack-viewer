import { expect, test } from '@playwright/test';

/** A line's icon in its layer picks and unpicks it, by mouse and keyboard, as its checkbox in Tracks does. */
test('picks and unpicks a line by its icon, without moving the row', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles('src/test/fixtures/multi-segment.kml');
  await page.getByRole('button', { name: 'Items of Legs' }).click();
  await page.getByRole('button', { name: 'Items of Three-part route' }).click();

  const icon = page.getByRole('button', { name: 'Pick Leg one' });
  const row = page.getByRole('listitem').filter({ has: icon }).last();
  const inTracks = page.getByRole('region', { name: 'Tracks' }).getByRole('checkbox', { name: /^Leg one/ });
  await expect(icon).toHaveAttribute('aria-pressed', 'false');
  // The glyph takes the 18px it took as a plain icon.
  expect(await icon.evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight])).toEqual([18, 18]);
  const height = (await row.boundingBox())!.height;

  await icon.click();
  await expect(icon).toHaveAttribute('aria-pressed', 'true');
  await expect(inTracks).toBeChecked();
  expect((await row.boundingBox())!.height).toBe(height);
  await icon.click();
  await expect(icon).toHaveAttribute('aria-pressed', 'false');
  await expect(inTracks).not.toBeChecked();

  await icon.press('Enter');
  await expect(inTracks).toBeChecked();
  await icon.press('Space');
  await expect(inTracks).not.toBeChecked();
  await expect(icon).toBeFocused();

  // Hidden from the map, a line can still be picked, as in Tracks.
  await page.getByRole('checkbox', { name: 'Tick Leg one' }).uncheck();
  await icon.click();
  await expect(inTracks).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Tick Leg one' })).not.toBeChecked();

  // A point cannot be picked: its icon stays an image.
  await expect(page.getByRole('img', { name: 'Point' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pick Café' })).toHaveCount(0);
});
