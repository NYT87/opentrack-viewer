import { describe, expect, it } from 'vitest';
import { readBinaryFixture, readFixture } from '../test/helpers/fixtures';
import { MAX_ACTIVITY_FILE_BYTES } from '../parsers/limits';
import { openKml, EMPTY_PROJECT } from './kmlLayers';
import { readKmz } from './kmz';

const bytes = (name: string) => new Uint8Array(readBinaryFixture(name));
/** The first central directory entry's offset (the fixtures have no archive comment). */
const centralAt = (b: Uint8Array) => new DataView(b.buffer).getUint32(b.length - 22 + 16, true);
const patch = (name: string, edit: (b: Uint8Array, view: DataView, cd: number) => void) => {
  const b = bytes(name).slice();
  edit(b, new DataView(b.buffer), centralAt(b));
  return b.buffer;
};

describe('readKmz (AV-1501, TD-116)', () => {
  const kml = readFixture('route-linestring.kml');

  it('reads a deflated and a stored entry as the KML itself, giving the same layers', async () => {
    const deflated = await readKmz(readBinaryFixture('route-linestring.kmz'));
    const stored = await readKmz(readBinaryFixture('route-linestring-stored.kmz'));
    expect(deflated.text).toBe(kml);
    expect(stored.text).toBe(kml);
    expect(deflated.others).toBe(1);
    expect(stored.others).toBe(0);
    expect(openKml(EMPTY_PROJECT, deflated.text, 'a.kmz').project.layers).toEqual(openKml(EMPTY_PROJECT, kml, 'a.kmz').project.layers);
  });

  it('picks doc.kml, else the first KML at the root, else the first anywhere', async () => {
    // Entries are renamed in place (same length), so the offsets stay true. The icon's bytes are `not really a png`.
    const read = async (names: string[]) => (await readKmz(patchNames('route-linestring.kmz', names))).text;
    expect(await read(['DOC.KML', 'aaaaaaaaaa.kml'])).toBe(kml);
    expect(await read(['abc.kml', 'files/icon.kml'])).toBe(kml);
    expect(await read(['a/b.kml', 'aaaaaaaaaa.kml'])).toBe('not really a png');
    expect(await read(['a/b.KML', 'files/icon.png'])).toBe(kml);
  });

  it('finds the end record before a comment, skipping a signature inside it', async () => {
    const b = bytes('route-linestring-stored.kmz');
    const comment = new TextEncoder().encode('hi PK\x05\x06 there');
    const out = new Uint8Array(b.length + comment.length);
    out.set(b);
    new DataView(out.buffer).setUint16(b.length - 2, comment.length, true);
    out.set(comment, b.length);
    expect((await readKmz(out.buffer)).text).toBe(kml);
  });

  it('refuses a truncated deflate stream and a stored entry running past the end', async () => {
    await expect(readKmz(patch('route-linestring.kmz', (_b, v, cd) => v.setUint32(cd + 20, 20, true)))).rejects.toThrow('is damaged');
    await expect(readKmz(patch('route-linestring-stored.kmz', (_b, v, cd) => v.setUint32(cd + 20, 0x7ffffff, true)))).rejects.toThrow('is damaged');
    await expect(readKmz(patch('route-linestring.kmz', (_b, v, cd) => v.setUint16(cd + 8, 0x40, true)))).rejects.toThrow('does not read');
  });

  it('says there is no KML inside', async () => {
    await expect(readKmz(patchNames('route-linestring.kmz', ['doc.txt', 'files/icon.png']))).rejects.toThrow('has no KML inside');
  });

  it('refuses a damaged archive', async () => {
    const good = bytes('route-linestring.kmz');
    await expect(readKmz(new ArrayBuffer(0))).rejects.toThrow('is damaged or not a KMZ');
    await expect(readKmz(new TextEncoder().encode('<kml/>').buffer)).rejects.toThrow('is damaged or not a KMZ');
    await expect(readKmz(good.slice(0, good.length - 30).buffer)).rejects.toThrow('is damaged or not a KMZ');
    // The central directory pointing past the end; a local header that is not one; a corrupt deflate stream.
    await expect(readKmz(patch('route-linestring.kmz', (_b, v) => v.setUint32(v.byteLength - 6, 0x7fffffff, true)))).rejects.toThrow('is damaged');
    await expect(readKmz(patch('route-linestring.kmz', (_b, v) => v.setUint32(0, 0, true)))).rejects.toThrow('is damaged');
    await expect(readKmz(patch('route-linestring.kmz', (b) => b.fill(0xff, 40, 60)))).rejects.toThrow('is damaged');
  });

  it('refuses a stored size or an archive over the limit, and stops inflating past it', async () => {
    await expect(readKmz(new Blob([new Uint8Array(MAX_ACTIVITY_FILE_BYTES + 1)]))).rejects.toThrow('32 MiB');
    // The central directory states a size over the limit.
    await expect(readKmz(patch('route-linestring.kmz', (_b, v, cd) => v.setUint32(cd + 24, MAX_ACTIVITY_FILE_BYTES + 1, true)))).rejects.toThrow('too large once unpacked');
    // It understates the size: 33 MiB of zeros deflates to about 33 KiB, and inflation must stop.
    const { deflateRawSync } = await import('node:zlib');
    const bomb = deflateRawSync(Buffer.alloc(MAX_ACTIVITY_FILE_BYTES + 1024));
    await expect(readKmz(zipOf(bomb))).rejects.toThrow('too large once unpacked');
  });

  it('refuses encrypted, ZIP64, multi-disk and other methods as a ZIP feature it does not read', async () => {
    const unsupported = 'uses a ZIP feature this app does not read';
    await expect(readKmz(patch('route-linestring.kmz', (_b, v, cd) => v.setUint16(cd + 8, 1, true)))).rejects.toThrow(unsupported);
    await expect(readKmz(patch('route-linestring.kmz', (_b, v, cd) => v.setUint16(cd + 10, 12, true)))).rejects.toThrow(unsupported);
    await expect(readKmz(patch('route-linestring.kmz', (_b, v, cd) => v.setUint32(cd + 20, 0xffffffff, true)))).rejects.toThrow(unsupported);
    await expect(readKmz(patch('route-linestring.kmz', (_b, v) => v.setUint16(v.byteLength - 22 + 4, 1, true)))).rejects.toThrow(unsupported);
    await expect(readKmz(patch('route-linestring.kmz', (_b, v) => v.setUint16(v.byteLength - 22 + 10, 0xffff, true)))).rejects.toThrow(unsupported);
    // A ZIP64 end locator just before the end record.
    const b = bytes('route-linestring.kmz');
    const withLocator = new Uint8Array(b.length + 20);
    withLocator.set(b.subarray(0, b.length - 22));
    new DataView(withLocator.buffer).setUint32(b.length - 22, 0x07064b50, true);
    withLocator.set(b.subarray(b.length - 22), b.length - 2);
    await expect(readKmz(withLocator.buffer)).rejects.toThrow(unsupported);
  });
});

/** Renames the central directory entries and their local headers to names of the same length. */
function patchNames(name: string, to: string[]): ArrayBuffer {
  const b = bytes(name).slice();
  const v = new DataView(b.buffer);
  const names = to.map((n) => new TextEncoder().encode(n));
  let at = centralAt(b);
  for (const [i, n] of names.entries()) {
    const length = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    if (length !== n.length) throw new Error(`test name ${to[i]} must be ${length} bytes`);
    b.set(n, at + 46);
    b.set(n, local + 30);
    at += 46 + length;
  }
  return b.buffer;
}

/** A one-entry archive around raw deflate bytes, whose stated size is a lie of 10 bytes. */
function zipOf(body: Uint8Array): ArrayBuffer {
  const name = new TextEncoder().encode('doc.kml');
  const local = new Uint8Array(30 + name.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(8, 8, true);
  lv.setUint16(26, name.length, true);
  local.set(name, 30);
  const central = new Uint8Array(46 + name.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(10, 8, true);
  cv.setUint32(20, body.length, true);
  cv.setUint32(24, 10, true);
  cv.setUint16(28, name.length, true);
  central.set(name, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length + body.length, true);
  const out = new Uint8Array(local.length + body.length + central.length + end.length);
  out.set(local);
  out.set(body, local.length);
  out.set(central, local.length + body.length);
  out.set(end, local.length + body.length + central.length);
  return out.buffer;
}
