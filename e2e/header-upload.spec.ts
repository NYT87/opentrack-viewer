import { expect, test } from '@playwright/test';

test('on a phone, the header holds the upload button beside Close activity without overlap', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('./#/viewer');
  await page.getByTestId('file-input').setInputFiles('src/test/fixtures/simple-route.gpx');
  const header = page.locator('.shell__header');
  await expect(header.getByRole('button', { name: 'Close activity' })).toBeVisible();
  await header.getByRole('button', { name: /Tools/ }).click();
  await page.getByRole('menuitem', { name: /KML layers/ }).click();
  await page.getByTestId('kml-input').setInputFiles('src/test/fixtures/elevation-two-lines.kml');

  // The button opens the picker, and what is chosen is added to what is open.
  const choosing = page.waitForEvent('filechooser');
  await header.getByRole('button', { name: 'Add files' }).click();
  await (await choosing).setFiles('src/test/fixtures/route-linestring.kml');
  await expect(page.getByRole('textbox', { name: 'File name' })).toHaveCount(2);

  const boxes = await header.locator('a, button').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  for (const [i, a] of boxes.entries()) {
    expect(a.left).toBeGreaterThanOrEqual(0);
    expect(a.right).toBeLessThanOrEqual(320);
    for (const b of boxes.slice(i + 1)) {
      expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true);
    }
  }
});
