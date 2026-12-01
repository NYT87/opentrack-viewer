import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * AV-1008. A guard at the source: the code that touches a reader's video,
 * telemetry and rendered frames contains no way to send them anywhere, and
 * does not persist them. The browser test (`e2e/overlay-privacy.spec.ts`)
 * watches what a page actually does; this one stops the code that would make it
 * do otherwise from being written in the first place, and runs in every unit
 * run, not only in the browser job.
 *
 * Reading from the origin-private file system is deliberately not forbidden: the
 * export writes its archive there and deletes it. What is forbidden is
 * network transmission and application persistence of source activity data.
 * Temporary export files are reclaimed according to the documented ownership policy.
 */
const SRC = join(process.cwd(), 'src');

export const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'fetch', pattern: /\bfetch\s*\(/ },
  { name: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/ },
  { name: 'sendBeacon', pattern: /\bsendBeacon\b/ },
  { name: 'WebSocket', pattern: /\bWebSocket\b/ },
  { name: 'EventSource', pattern: /\bEventSource\b/ },
  { name: 'Image()', pattern: /\bnew\s+Image\s*\(/ },
  { name: 'importScripts', pattern: /\bimportScripts\b/ },
  { name: 'a remote URL', pattern: /['"`]https?:\/\//i },
  { name: 'localStorage', pattern: /\blocalStorage\b/ },
  { name: 'sessionStorage', pattern: /\bsessionStorage\b/ },
  { name: 'indexedDB', pattern: /\bindexedDB\b/ },
  { name: 'cookies', pattern: /\bdocument\.cookie\b/ },
  { name: 'Cache API', pattern: /\bcaches\.(open|put|match)\b/ },
];

/** What a source file does wrong, if anything. Comments are not code, so they are skipped. */
export function violationsIn(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  return FORBIDDEN.filter(({ pattern }) => pattern.test(code)).map(({ name }) => name);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__golden__' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry) ? [path] : [];
  });
}

/** Everything that handles the overlay's video, telemetry or frames. */
const overlayFiles = [
  ...sourceFiles(join(SRC, 'overlay')),
  join(SRC, 'state/overlayStore.ts'),
  // AV-1018 (TD-086). The reader's own maximum heart rate and FTP: in memory, never in storage.
  join(SRC, 'state/personalStore.ts'),
  join(SRC, 'app/OverlayPage.tsx'),
  join(SRC, 'components/OverlayControls.tsx'),
  join(SRC, 'components/OverlayExportPanel.tsx'),
  join(SRC, 'components/OverlayLayer.tsx'),
  join(SRC, 'components/OverlayPreview.tsx'),
  join(SRC, 'components/BurnedInExportPanel.tsx'),
  // AV-1033 (TD-105). Data for editors: the overlay's numbers written to files, kept nowhere.
  join(SRC, 'components/EditorDataPanel.tsx'),
  join(SRC, 'components/RouteOverlayPanel.tsx'),
  join(SRC, 'components/RouteOverlayLink.tsx'),
];

/** AV-1302 (TD-110). The log parsers, the worker and the mapping step: files read, sent nowhere, kept nowhere but the mapping memory. */
const logFiles = [...sourceFiles(join(SRC, 'parsers/logs')), ...sourceFiles(join(SRC, 'parsers/csv')), ...sourceFiles(join(SRC, 'parsers/vbo')), ...sourceFiles(join(SRC, 'parsers/nmea')), join(SRC, 'components/ColumnMappingDialog.tsx'), join(SRC, 'state/columnMappingStore.ts')];

describe('the overlay code can send nothing anywhere and keeps nothing (AV-1008)', () => {
  it('covers the files that handle the video, the telemetry and the frames', () => {
    const names = overlayFiles.map((file) => relative(SRC, file));
    expect(names).toEqual(
      expect.arrayContaining([
        'overlay/timeline.ts',
        'overlay/export/exportWorker.ts',
        'overlay/export/burnRun.ts',
        'overlay/export/archiveSink.ts',
        'components/OverlayPreview.tsx',
        'components/BurnedInExportPanel.tsx',
        'components/RouteOverlayPanel.tsx',
        'overlay/export/drawRouteImage.ts',
        'overlay/routeImage.ts',
        'app/OverlayPage.tsx',
        'state/personalStore.ts',
        'overlay/zones.ts',
        'overlay/export/drawZones.ts',
        // AV-1021 (TD-090). Splits: the laps and the distance cut into times, drawn and kept nowhere.
        'overlay/splits.ts',
        'overlay/export/drawSplits.ts',
      ]),
    );
    expect(overlayFiles.length).toBeGreaterThan(20);
  });

  it.each(overlayFiles.map((file) => [relative(SRC, file), file]))('%s', (name, file) => {
    // AV-1030 (TD-102). The one `new Image()`: it decodes an SVG, given nothing but the `blob:` URL of the reader's own file (checked below).
    // AV-1031 (TD-103). `fonts.ts` fetches the bundled fonts from this app's own path; `fontStore.ts` keeps the fonts the reader asked to keep (both checked below).
    const allowed = name === 'overlay/images.ts' ? ['Image()'] : name === 'overlay/fonts.ts' ? ['fetch'] : name === 'overlay/fontStore.ts' ? ['indexedDB'] : [];
    expect(violationsIn(readFileSync(file as string, 'utf8')).filter((violation) => !allowed.includes(violation))).toEqual([]);
  });

  it.each(logFiles.map((file) => [relative(SRC, file), file]))('log code %s sends nothing and stores nothing', (name, file) => {
    const allowed = name === 'parsers/csv/mappingMemory.ts' ? ['localStorage'] : [];
    expect(violationsIn(readFileSync(file as string, 'utf8')).filter((violation) => !allowed.includes(violation))).toEqual([]);
  });

  it('gives the one image element only the blob URL of the reader’s own SVG, which is revoked (AV-1030)', () => {
    const code = readFileSync(join(SRC, 'overlay/images.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(code.match(/new Image\(/g)).toHaveLength(1);
    expect([...code.matchAll(/\.src\s*=\s*([^;]+);/g)].map((match) => match[1])).toEqual(['url']);
    expect(code).toMatch(/const url = URL\.createObjectURL\(/);
    expect(code).toMatch(/URL\.revokeObjectURL\(url\)/);
    // Never put into the page.
    expect(code).not.toMatch(/innerHTML|insertAdjacentHTML|appendChild|DOMParser|createElement/);
  });

  it('lets fonts.ts fetch only a bundled font from the app’s own path, and fontStore.ts open only its own database (AV-1031)', () => {
    const strip = (file: string) => readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const fonts = strip('overlay/fonts.ts');
    expect(fonts.match(/\bfetch\s*\(/g)).toHaveLength(1);
    expect([...fonts.matchAll(/\bfetch\s*\((\w+\([^)]*\))\)/g)].map((match) => match[1])).toEqual(['bundledFontUrl(font, weight)']);
    // The URL starts at the app's base path: no scheme, no other origin.
    expect(fonts).toMatch(/return `\$\{import\.meta\.env\.BASE_URL\}fonts\//);
    // Nothing else of the browser's storage or network.
    expect(violationsIn(fonts).filter((violation) => violation !== 'fetch')).toEqual([]);
    const store = strip('overlay/fontStore.ts');
    expect([...store.matchAll(/indexedDB\.open\(([^)]*)\)/g)].map((match) => match[1])).toEqual(['DB_NAME, 1']);
    expect(store).toMatch(/const DB_NAME = 'opentrack-fonts'/);
    expect(violationsIn(store).filter((violation) => violation !== 'indexedDB')).toEqual([]);
  });

  it('lets only three files keep anything in local storage: the display preferences, the column mappings and the timing lines (AV-1302, TD-110; AV-1303, TD-111)', () => {
    const users = sourceFiles(SRC).map((file) => relative(SRC, file)).filter((name) => violationsIn(readFileSync(join(SRC, name), 'utf8')).includes('localStorage'));
    expect(users.sort()).toEqual(['domain/laps/savedLines.ts', 'domain/preferences.ts', 'parsers/csv/mappingMemory.ts']);
    // The mapping memory touches one key, and writes only the mapping it is handed (its test reads the stored JSON).
    const memory = readFileSync(join(SRC, 'parsers/csv/mappingMemory.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(memory.match(/localStorage\??\.(\w+)/g)?.sort()).toEqual(['localStorage?.getItem', 'localStorage?.setItem']);
    expect(violationsIn(memory).filter((violation) => violation !== 'localStorage')).toEqual([]);
    // AV-1303 (TD-111). The timing lines touch one key, through get and set only, and send nothing.
    const lines = readFileSync(join(SRC, 'domain/laps/savedLines.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(lines.match(/localStorage\??\.(\w+)/g)?.sort()).toEqual(['localStorage?.getItem', 'localStorage?.setItem']);
    expect(lines.match(/'opentrack\.[\w.]+'/g)).toEqual(["'opentrack.timingLines.v1'"]);
    expect(violationsIn(lines).filter((violation) => violation !== 'localStorage')).toEqual([]);
  });

  it('keeps the rest of the timing code free of storage and the network (AV-1303)', () => {
    const files = [...sourceFiles(join(SRC, 'domain/laps')).filter((file) => !file.endsWith('savedLines.ts')), join(SRC, 'state/lapTimingStore.ts'), join(SRC, 'components/LapTimingPanel.tsx'), join(SRC, 'components/useLapTiming.ts')];
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) expect([relative(SRC, file), violationsIn(readFileSync(file, 'utf8'))]).toEqual([relative(SRC, file), []]);
  });

  describe('the guard itself catches what it is for', () => {
    it.each([
      ['fetch', "await fetch('/api', { method: 'POST', body: bytes })"],
      ['XMLHttpRequest', 'const x = new XMLHttpRequest();'],
      ['sendBeacon', 'navigator.sendBeacon(url, frame)'],
      ['WebSocket', 'new WebSocket(address)'],
      ['EventSource', 'new EventSource(address)'],
      ['Image()', 'new Image().src = url + telemetry'],
      ['importScripts', 'importScripts(remote)'],
      ['a remote URL', "const base = 'https://example.com/collect'"],
      ['localStorage', "localStorage.setItem('last', fileName)"],
      ['sessionStorage', 'sessionStorage.getItem(key)'],
      ['indexedDB', 'indexedDB.open("frames")'],
      ['cookies', 'document.cookie = value'],
      ['Cache API', "caches.open('frames')"],
    ])('flags %s', (name, code) => {
      expect(violationsIn(code)).toContain(name);
    });

    it('does not flag comments, local worker URLs, or the file system the export is written to', () => {
      const fine = `
        // Nothing is sent: no fetch( and no XMLHttpRequest here, as the plan says.
        /* a block comment about sendBeacon and localStorage */
        const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
        const root = await navigator.storage.getDirectory();
        const tail = 1; // see https://example.com/docs for why
      `;
      expect(violationsIn(fine)).toEqual([]);
    });
  });
});
