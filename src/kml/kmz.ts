import { MAX_ACTIVITY_FILE_BYTES, assertFileSize } from '../parsers/limits';

/**
 * AV-1501 (TD-116). A KMZ is a ZIP holding a KML (usually `doc.kml`) and the icons and images it draws.
 * This reads the central directory, picks the KML, and inflates that entry alone, in memory: nothing is
 * written out and nothing else in the archive is inflated.
 *
 * shortcut: no CRC check (a damaged deflate stream or a short entry is caught, a flipped byte in a stored
 * entry is not), no ZIP64; add both if archives over 4 GiB or integrity checks are ever wanted.
 */
const DAMAGED = 'the archive is damaged or not a KMZ';
const UNSUPPORTED = 'the archive uses a ZIP feature this app does not read';
const NO_KML = 'the archive has no KML inside';
const TOO_LARGE = 'the KML is too large once unpacked';

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** True when the bytes start a ZIP local header (`PK\x03\x04`). */
export const isZip = (head: Uint8Array) => head.length >= 4 && new DataView(head.buffer, head.byteOffset).getUint32(0, true) === LOCAL;

/** Inflates raw deflate bytes, giving up with `TOO_LARGE` once the output passes the limit. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    const source = new ReadableStream<Uint8Array>({ start: (c) => { c.enqueue(data); c.close(); } });
    reader = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  } catch {
    // A browser without DecompressionStream.
    throw new Error(UNSUPPORTED);
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_ACTIVITY_FILE_BYTES) throw new Error(TOO_LARGE);
      parts.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error instanceof Error && error.message === TOO_LARGE ? error : new Error(DAMAGED);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** The KML of a KMZ as text, and how many other files (icons, images) the archive holds. */
export async function readKmz(file: Blob | ArrayBuffer): Promise<{ text: string; others: number }> {
  const size = file instanceof Blob ? file.size : file.byteLength;
  assertFileSize(size);
  const bytes = new Uint8Array(file instanceof Blob ? await file.arrayBuffer().catch(() => { throw new Error('the file could not be read'); }) : file);
  const view = new DataView(bytes.buffer);
  const inside = (offset: number, length: number) => offset >= 0 && length >= 0 && offset + length <= bytes.length;

  // The end record is the last 22+ bytes, before a comment of up to 64 KiB.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    // The comment must reach the end, so a signature inside a comment is not taken for the record.
    if (view.getUint32(i, true) === EOCD && i + 22 + view.getUint16(i + 20, true) === bytes.length) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(DAMAGED);
  if (eocd >= 20 && view.getUint32(eocd - 20, true) === ZIP64_LOCATOR) throw new Error(UNSUPPORTED);
  const count = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (view.getUint16(eocd + 4, true) !== 0 || view.getUint16(eocd + 6, true) !== 0 || view.getUint16(eocd + 8, true) !== count) throw new Error(UNSUPPORTED);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error(UNSUPPORTED);
  if (!inside(cdOffset, cdSize)) throw new Error(DAMAGED);

  type Entry = { name: string; flags: number; method: number; csize: number; usize: number; offset: number; rank: number };
  const decoder = new TextDecoder();
  let best: Entry | undefined;
  let files = 0;
  let at = cdOffset;
  for (let i = 0; i < count; i++) {
    if (!inside(at, 46) || view.getUint32(at, true) !== CENTRAL) throw new Error(DAMAGED);
    const nameLength = view.getUint16(at + 28, true);
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (next > cdOffset + cdSize) throw new Error(DAMAGED);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    // Not directories, nor the AppleDouble copies macOS adds.
    if (!name.endsWith('/') && !name.startsWith('__MACOSX/')) {
      files++;
      if (/\.kml$/i.test(name)) {
        // doc.kml at the root, else the first KML at the root, else the first anywhere.
        const root = !name.includes('/');
        const rank = root && name.toLowerCase() === 'doc.kml' ? 0 : root ? 1 : 2;
        if (!best || rank < best.rank) {
          best = {
            name, rank, flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true),
            csize: view.getUint32(at + 20, true), usize: view.getUint32(at + 24, true), offset: view.getUint32(at + 42, true),
          };
        }
      }
    }
    at = next;
  }
  if (!best) throw new Error(NO_KML);
  if (best.flags & 1 || best.flags & 0x40) throw new Error(UNSUPPORTED);
  if (best.csize === 0xffffffff || best.usize === 0xffffffff || best.offset === 0xffffffff) throw new Error(UNSUPPORTED);
  if (best.method !== 0 && best.method !== 8) throw new Error(UNSUPPORTED);
  if (best.usize > MAX_ACTIVITY_FILE_BYTES) throw new Error(TOO_LARGE);
  if (!inside(best.offset, 30) || view.getUint32(best.offset, true) !== LOCAL) throw new Error(DAMAGED);
  const start = best.offset + 30 + view.getUint16(best.offset + 26, true) + view.getUint16(best.offset + 28, true);
  if (!inside(start, best.csize)) throw new Error(DAMAGED);
  const data = bytes.subarray(start, start + best.csize);
  const out = best.method === 0 ? data : await inflate(data);
  if (out.length > MAX_ACTIVITY_FILE_BYTES) throw new Error(TOO_LARGE);
  return { text: decoder.decode(out), others: files - 1 };
}
