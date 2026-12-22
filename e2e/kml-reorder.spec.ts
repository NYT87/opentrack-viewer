import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('drags an item of a layer to another place, and saves the KML in that order', async ({ page }) => {
  await page.goto('./#/kml-layers');
  const kml = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>D</name>${['one', 'two', 'three', 'four'].map((n, i) => `<Placemark><name>${n}</name><Point><coordinates>2,4${i}</coordinates></Point></Placemark>`).join('')}</Document></kml>`;
  await page.getByTestId('kml-input').setInputFiles({ name: 'list.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(kml) });
  await page.getByRole('button', { name: 'Items of D' }).click();
  const names = () => page.getByRole('textbox', { name: 'Item name' }).evaluateAll((all) => all.map((el) => (el as HTMLInputElement).value));
  const drag = async (from: string, to: string) => {
    const grip = page.getByRole('button', { name: `Reorder ${from}`, exact: true });
    await grip.scrollIntoViewIfNeeded();
    const a = (await grip.boundingBox())!;
    const b = (await page.getByRole('button', { name: `Reorder ${to}`, exact: true }).boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + (b.y > a.y ? 6 : -6), { steps: 12 });
    await page.mouse.up();
  };
  await page.getByRole('button', { name: 'Reorder four' }).scrollIntoViewIfNeeded();
  await drag('one', 'three');
  await expect.poll(names).toEqual(['two', 'three', 'one', 'four']);
  await drag('four', 'two');
  await expect.poll(names).toEqual(['four', 'two', 'three', 'one']);
  // Let go, the pointer moves nothing more.
  await page.mouse.move(300, 300);
  expect(await names()).toEqual(['four', 'two', 'three', 'one']);

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Save list\.kml/ }).click();
  const saved = readFileSync(await (await downloading).path(), 'utf8');
  expect([...saved.matchAll(/<Placemark[^>]*><name>([^<]+)</g)].map((m) => m[1])).toEqual(['four', 'two', 'three', 'one']);
});
