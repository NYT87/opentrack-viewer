import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const line = (name: string, coordinates: string) => `<Placemark><name>${name}</name><LineString><coordinates>${coordinates}</coordinates></LineString></Placemark>`;
const KML = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Trip</name>
${line('Climb', '0,51.5,100 0,51.501,130.5 0,51.502,120')}
${line('Flat', '1,51.5,0 1,51.501,0')}
${line('Holed', '2,51.5,10 0,0,10 2,51.501,20')}
${line('Nowhere', '0,0 0,0')}
<Placemark><name>Café</name><Point><coordinates>0,51.5</coordinates></Point></Placemark>
<Placemark><name>Park</name><Polygon><outerBoundaryIs><LinearRing><coordinates>0,51 1,51 1,52 0,51</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`;

async function open(page: Page) {
  await page.goto('./#/kml-layers');
  await page.getByTestId('kml-input').setInputFiles({ name: 'trip.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(KML) });
  await page.getByRole('button', { name: 'Items of Trip' }).click();
}

async function downloadGpx(page: Page, item: string) {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: `Download ${item} as GPX`, exact: true }).click();
  const saved = await downloading;
  return { fileName: saved.suggestedFilename(), xml: readFileSync(await saved.path(), 'utf8') };
}

test('downloads one track of a layer as GPX, as it is now, asking no elevation service', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => { if (request.url().includes('elevation-tiles')) asked.push(request.url()); });
  await open(page);
  // Lines only: not the point, nor the polygon.
  await expect(page.getByRole('button', { name: /^Download .* as GPX$/ })).toHaveCount(4);

  // Renamed, and a point taken out: the file has both.
  const name = page.getByRole('textbox', { name: 'Item name' }).first();
  await name.fill('Up & over/the hill.gpx');
  await name.press('Enter');
  await page.getByRole('checkbox', { name: /^Up & over/ }).check();
  await page.getByRole('button', { name: 'Edit points' }).click();
  await page.getByRole('button', { name: 'Remove this point' }).click();
  const climb = await downloadGpx(page, 'Up & over/the hill.gpx');
  expect(climb.fileName).toBe('Up-over-the-hill.gpx');
  expect(climb.xml).toContain('<name>Up &amp; over/the hill.gpx</name>');
  expect([...climb.xml.matchAll(/<trkpt lat="([^"]+)"/g)].map((m) => m[1])).toEqual(['51.5010000', '51.5020000']);
  expect([...climb.xml.matchAll(/<ele>([^<]+)</g)].map((m) => m[1])).toEqual(['130.5', '120']);
  expect(climb.xml).not.toContain('<time>');

  // Every altitude 0 is no elevation, and none is made up.
  const flat = await downloadGpx(page, 'Flat');
  expect(flat.fileName).toBe('Flat.gpx');
  expect(flat.xml.match(/<trkpt /g)).toHaveLength(2);
  expect(flat.xml).not.toContain('<ele>');
  expect(asked).toEqual([]);

  // What the file could not hold, and a track that cannot be written, are said among the notes.
  const notes = page.getByRole('status', { name: 'Notes' });
  await downloadGpx(page, 'Holed');
  await expect(notes).toContainText('1 of 3 points have no usable coordinates');
  await page.getByRole('button', { name: 'Download Nowhere as GPX' }).click();
  await expect(notes).toContainText('Nowhere could not be saved as GPX');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  test("keeps a row's buttons on one line, inside it", async ({ page }) => {
    await open(page);
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 700 });
      const row = (await page.locator('[data-item]').first().boundingBox())!;
      expect(row.x + row.width).toBeLessThanOrEqual(width);
      const buttons = await page.getByRole('button', { name: /^(Download|Show|Delete) Climb/ }).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
      expect(buttons).toHaveLength(3);
      expect(new Set(buttons.map((b) => b.top)).size).toBe(1);
      for (const b of buttons) expect(b.right).toBeLessThanOrEqual(row.x + row.width + 0.5);
    }
  });
});
