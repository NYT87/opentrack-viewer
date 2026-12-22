import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** A track's points on the KML layers page, dragged on the real map, and the track split at one. */
test('drags a point of a track, splits the track there, and saves both halves', async ({ page }) => {
  await page.goto('./#/viewer');
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Basemap tiles').uncheck();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.goto('./#/kml-layers');
  // The middle point is the centre of the line's box, so of the fitted map.
  const kml = '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Road</name><LineString><coordinates>2,41,5 2.01,41,6 2.02,41,7</coordinates></LineString></Placemark></Document></kml>';
  await page.getByTestId('kml-input').setInputFiles({ name: 'road.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(kml) });
  await page.getByRole('checkbox', { name: /^Road/ }).check();

  const canvas = page.getByTestId('kml-map').locator('.maplibregl-canvas');
  const latitude = page.getByRole('textbox', { name: 'Latitude' });
  // Picked is enough to drag a point; the drag is taken back, and the line stays picked.
  const undo = page.getByRole('button', { name: 'Undo point edit' });
  await expect(async () => {
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 40, { steps: 5 });
    await page.mouse.up();
    await expect(undo).toBeEnabled({ timeout: 500 });
  }).toPass();
  await undo.click();
  await expect(page.getByRole('checkbox', { name: /^Road/ })).toBeChecked();
  await page.getByRole('button', { name: 'Edit points' }).click();
  await expect(latitude).toHaveValue('41');

  await expect(async () => {
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByText('Point 2 of 3')).toBeVisible({ timeout: 500 });
  }).toPass();
  const box = (await canvas.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await latitude.inputValue())).toBeGreaterThan(41.0005);
  // The drag moved the point, not the map: the handle is where it was let go.
  await page.getByRole('slider', { name: 'Selected point' }).fill('1');
  await page.mouse.click(x, y - 60);
  await expect(page.getByText('Point 2 of 3')).toBeVisible();

  // Pressed on the real map, then Delete: the point goes, and Undo brings it back.
  await page.keyboard.press('Delete');
  await expect(page.getByText('Point 2 of 2')).toBeVisible();
  await undo.click();
  await expect(page.getByText('Point 2 of 3')).toBeVisible();

  await page.getByRole('button', { name: 'Split at this point' }).click();
  await expect(page.getByRole('status', { name: 'Notes' })).toContainText('Split Road in two.');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Save road\.kml/ }).click();
  const saved = readFileSync(await (await downloading).path(), 'utf8');
  const lines = [...saved.matchAll(/<coordinates>([^<]+)</g)].map((m) => m[1]!.split(' '));
  expect(lines.map((l) => l.length)).toEqual([2, 2]);
  expect(lines[0]![1]).toBe(lines[1]![0]);
  expect(lines[0]![1]).toMatch(/,6$/);
});
