import { expect, test } from '@playwright/test';

const KML = '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Road</name><LineString><coordinates>2,41 2.01,41 2.02,41</coordinates></LineString></Placemark></Document></kml>';

test('drags a point with Shift held, and the map without it', async ({ page }) => {
  await page.goto('./#/route-builder');
  await page.getByRole('banner').getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Basemap tiles').uncheck();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.getByText(/^Plan a track:/)).toBeVisible();
  // No timestamps: straight into the planned track. Its middle point is the centre of the fitted map.
  await page.getByTestId('track-input').setInputFiles({ name: 'road.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(KML) });
  await expect(page.getByText(/^Plan a track:/)).toHaveCount(0);

  const canvas = page.getByRole('region', { name: 'Draft map' }).locator('.maplibregl-canvas');
  const editor = page.getByRole('region', { name: 'Edit points' });
  const latitude = editor.getByRole('form', { name: 'Move the selected point' }).getByLabel('Latitude');
  const centre = async () => {
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  await expect(async () => {
    const [x, y] = await centre();
    await page.mouse.click(x, y);
    await expect(editor).toContainText('Selected: point 2 of 3', { timeout: 500 });
  }).toPass();
  const drag = async (fromY: number, by: number) => {
    const [x, y] = await centre();
    await page.mouse.move(x, y + fromY);
    await page.mouse.down();
    await page.mouse.move(x, y + fromY + by, { steps: 6 });
    await page.mouse.up();
  };

  await page.keyboard.down('Shift');
  await drag(0, -50);
  await page.keyboard.up('Shift');
  await expect.poll(async () => Number(await latitude.inputValue())).toBeGreaterThan(41.0003);
  const moved = await latitude.inputValue();
  // Neither the map nor its zoom changed: the point is where it was let go.
  await editor.getByRole('button', { name: 'Deselect' }).click();
  const [x, y] = await centre();
  await page.mouse.click(x, y - 50);
  await expect(editor).toContainText('Selected: point 2 of 3');

  // Without Shift the same drag moves the map, not the point.
  await drag(-50, 80);
  await expect(latitude).toHaveValue(moved);
  await editor.getByRole('button', { name: 'Undo last edit' }).click();
  await expect(latitude).toHaveValue(/^41(\.0+)?$/);
});
