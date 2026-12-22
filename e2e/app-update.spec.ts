import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveBasePath } from '../base-path';

/** The build served from a port of its own, so a test can deploy a "new version" of it. */
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const base = resolveBasePath();
let server: Server;
let deployed: string;
let url: string;
/** The worker as it was before it waited to be told: no takeover script. */
let legacy: boolean;

test.beforeEach(async () => {
  deployed = 'one';
  legacy = false;
  server = createServer(async (request, response) => {
    const path = new URL(request.url!, 'http://x').pathname.slice(base.length) || 'index.html';
    try {
      let body: Buffer | string = await readFile(join(process.cwd(), 'dist', path));
      if (path === 'index.html') body = body.toString().replace('<html', `<html data-version="${deployed}"`);
      if (path === 'sw.js') body = body.toString().replace(/(url:"index\.html",revision:")[^"]*/, `$1${deployed}`).replace(legacy ? /importScripts\("sw-takeover\.js"\)[,;]?/ : /$^/, '');
      response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}${base}`;
});
test.afterEach(() => {
  server.closeAllConnections();
  server.close();
});

test('a returning visit gets a new version by itself; a page in use is asked first', async ({ page }) => {
  const version = page.locator('html');
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // Nobody has used the page: it opens from the cache, then reloads into the new version.
  deployed = 'two';
  await page.reload();
  await expect(version).toHaveAttribute('data-version', 'two', { timeout: 20_000 });

  // In use, with the tab returned to: nothing is reloaded until the reader says so.
  await page.getByRole('button', { name: 'Tools' }).click();
  deployed = 'three';
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const notice = page.getByRole('status').filter({ hasText: 'A new version is ready' });
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(version).toHaveAttribute('data-version', 'two');
  await notice.getByRole('button', { name: 'Reload' }).click();
  await expect(version).toHaveAttribute('data-version', 'three', { timeout: 20_000 });
  await expect(notice).toHaveCount(0);
});

test('the worker of a version that never asked is replaced at once, for the next load', async ({ page }) => {
  legacy = true;
  const script = await (await fetch(`${url}sw.js`)).text();
  expect(script).not.toContain('importScripts("sw-takeover');
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByRole('button', { name: 'Tools' }).click();

  legacy = false;
  deployed = 'two';
  await page.evaluate(async () => {
    const changed = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve));
    await (await navigator.serviceWorker.ready).update();
    await changed;
  });
  await expect(page.locator('html')).toHaveAttribute('data-version', 'one');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-version', 'two');
});
