import { OverlayExportError } from './errors';
import { rateFromFps, sameFrameRate, type SourceTimecode } from '../timecode';
import type { ZipSink } from './zip';

/**
 * AV-1034 (TD-106). A QuickTime movie of PNG pictures, streaming: the overlay's
 * frames as the samples of one `png ` video track, with a timecode track when
 * the source has one. The muxing library has no PNG codec, so the boxes are
 * written here, following Apple's QuickTime File Format Specification.
 *
 * Layout: `ftyp`, then `mdat` (a 64-bit size, patched at the end: the frames'
 * total is not known until the last is drawn), then `moov` with every table. The
 * sample offsets are `co64`, so a file past 4 GB is as valid as a small one.
 * Every frame lasts the same: the timescale is the rate's numerator and a frame's
 * duration its denominator, so 24000/1001 is exact, not rounded.
 */

export interface MovSink extends ZipSink {
  /** Writes at an absolute position without moving the end: patches the `mdat` size. */
  writeAt(chunk: Uint8Array, position: number): void;
}

export interface MovOptions {
  width: number;
  height: number;
  fps: number;
  /** AV-1026. The source's timecode at the first frame; absent writes no timecode track. */
  timecode?: SourceTimecode;
}

/**
 * The timecode a movie carries: the camera's own (not one guessed from the file's creation time), and only
 * at the source's frame rate, where its counter and label mean what the track says.
 */
export function movTimecode(fps: number, timecode: SourceTimecode | undefined): SourceTimecode | undefined {
  return timecode?.source === 'timecode-track' && sameFrameRate(fps, timecode) ? timecode : undefined;
}

const enc = new TextEncoder();
const ascii = (text: string) => enc.encode(text);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Big-endian unsigned numbers, `sizes` bytes each: QuickTime is big-endian throughout. */
function numbers(sizes: 1 | 2 | 4 | 8, ...values: number[]): Uint8Array {
  const out = new Uint8Array(sizes * values.length);
  const view = new DataView(out.buffer);
  values.forEach((value, i) => {
    if (sizes === 1) view.setUint8(i, value);
    else if (sizes === 2) view.setUint16(i * 2, value);
    else if (sizes === 4) view.setUint32(i * 4, value);
    else view.setBigUint64(i * 8, BigInt(value));
  });
  return out;
}
const u8 = (...v: number[]) => numbers(1, ...v);
const u16 = (...v: number[]) => numbers(2, ...v);
const u32 = (...v: number[]) => numbers(4, ...v);
const zeros = (length: number) => new Uint8Array(length);

export function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts);
  return concat([u32(8 + body.length), ascii(type), body]);
}
const fullBox = (type: string, version: number, flags: number, ...parts: Uint8Array[]) =>
  box(type, u32(((version << 24) | flags) >>> 0), ...parts);

/** A Pascal string (length byte first), padded with zeros to `size` bytes when given. */
function pascal(text: string, size?: number): Uint8Array {
  const bytes = ascii(text).slice(0, 255);
  const out = concat([u8(bytes.length), bytes]);
  return size === undefined ? out : concat([out, zeros(Math.max(0, size - out.length))]);
}

/** QuickTime's clock starts on 1904-01-01. */
const QT_EPOCH_OFFSET = 2_082_844_800;
/** The identity matrix, 16.16 fixed point, the last column 2.30. */
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

const VIDEO_TRACK = 1;
const TIMECODE_TRACK = 2;
const MAX_U32 = 0xffffffff;

const handler = (subtype: string, name: string) =>
  fullBox('hdlr', 0, 0, ascii('mhlr'), ascii(subtype), u32(0, 0, 0), pascal(name));

// A self-contained reference: the data is in this file.
const dataHandler = fullBox('hdlr', 0, 0, ascii('dhlr'), ascii('alis'), u32(0, 0, 0), pascal(''));
const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('alis', 0, 1)));

export class MovWriter {
  private readonly sizes: number[] = [];
  private readonly rate: { numerator: number; denominator: number };
  private readonly timecodeSample?: Uint8Array;
  private readonly ftyp = box('ftyp', ascii('qt  '), u32(0x20050300), ascii('qt  '));
  /** Where the next byte goes: the sink's end. */
  private offset = 0;
  private started = false;

  constructor(
    private readonly sink: MovSink,
    private readonly options: MovOptions,
    private readonly created: Date = new Date(),
  ) {
    const rate = rateFromFps(options.fps);
    if (!rate) throw new OverlayExportError('render_failed', 'This frame rate cannot be written to a movie.');
    this.rate = rate;
    if (options.timecode) this.timecodeSample = u32(options.timecode.startFrame);
  }

  get bytesWritten(): number {
    return this.offset;
  }

  private async put(chunk: Uint8Array): Promise<void> {
    await this.sink.write(chunk);
    this.offset += chunk.length;
  }

  /** `ftyp`, the open `mdat` and the timecode's one sample, which leads the data. */
  async begin(): Promise<void> {
    this.started = true;
    await this.put(this.ftyp);
    // Size 1 means the real size follows as 64 bits; patched in `finish`.
    await this.put(concat([u32(1), ascii('mdat'), numbers(8, 0)]));
    if (this.timecodeSample) await this.put(this.timecodeSample);
  }

  /** One frame: a PNG, whole. */
  async addFrame(png: Uint8Array): Promise<void> {
    if (!this.started) await this.begin();
    if (png.length > MAX_U32) throw new OverlayExportError('too_large', 'A frame is larger than a movie can hold.');
    this.sizes.push(png.length);
    await this.put(png);
  }

  /** Writes `moov` and patches the `mdat` size. The movie is complete after this. */
  async finish(): Promise<{ bytes: number }> {
    if (!this.started) await this.begin();
    const { numerator: timescale, denominator: frameDuration } = this.rate;
    const frames = this.sizes.length;
    const duration = frames * frameDuration;
    // shortcut: version-0 headers hold 32-bit durations (19 hours at 60 fps); version 1 if it ever matters.
    if (duration > MAX_U32) {
      throw new OverlayExportError('too_large', 'This overlay is longer than a movie file can state.');
    }
    const mdatStart = this.ftyp.length;
    const mdatEnd = this.offset;
    await this.put(this.moov(timescale, frameDuration, frames, duration));
    this.sink.writeAt(numbers(8, mdatEnd - mdatStart), mdatStart + 8);
    return { bytes: this.offset };
  }

  private moov(timescale: number, frameDuration: number, frames: number, duration: number): Uint8Array {
    const { width, height, timecode } = this.options;
    const made = u32(Math.floor(this.created.getTime() / 1000) + QT_EPOCH_OFFSET);
    const times = concat([made, made]);
    const dataStart = this.ftyp.length + 16;
    const timecodeBytes = this.timecodeSample?.length ?? 0;

    const trackHeader = (id: number, picture: boolean) =>
      fullBox(
        'tkhd', 0, 0xf,
        times, u32(id, 0, duration), zeros(8), u16(0, 0, 0, 0), MATRIX,
        u32(picture ? width * 0x10000 : 0, picture ? height * 0x10000 : 0),
      );
    const mediaHeader = fullBox('mdhd', 0, 0, times, u32(timescale, duration), u16(0, 0));
    const table = (entry: Uint8Array, count: number, perSample: number, sizes: Uint8Array, offsets: Uint8Array) =>
      box(
        'stbl',
        fullBox('stsd', 0, 0, u32(1), entry),
        fullBox('stts', 0, 0, u32(1, count, perSample)),
        fullBox('stsc', 0, 0, u32(1, 1, 1, 1)),
        sizes,
        offsets,
      );

    const picture = box(
      'png ',
      zeros(6), u16(1),
      u16(0, 0), u32(0, 0x200, 0x200), u16(width, height), u32(0x480000, 0x480000, 0), u16(1),
      pascal('PNG', 32), u16(32, 0xffff),
    );
    const frameSizes = new Uint8Array(frames * 4);
    const offsets = new Uint8Array(frames * 8);
    const sizeView = new DataView(frameSizes.buffer);
    const offsetView = new DataView(offsets.buffer);
    let at = dataStart + timecodeBytes;
    this.sizes.forEach((size, i) => {
      sizeView.setUint32(i * 4, size);
      offsetView.setBigUint64(i * 8, BigInt(at));
      at += size;
    });
    const video = box(
      'trak',
      trackHeader(VIDEO_TRACK, true),
      ...(timecode ? [box('tref', box('tmcd', u32(TIMECODE_TRACK)))] : []),
      box(
        'mdia',
        mediaHeader,
        handler('vide', 'Overlay'),
        box(
          'minf',
          fullBox('vmhd', 0, 1, u16(0, 0, 0, 0)),
          dataHandler,
          dinf,
          table(
            picture, frames, frameDuration,
            fullBox('stsz', 0, 0, u32(0, frames), frameSizes),
            fullBox('co64', 0, 0, u32(frames), offsets),
          ),
        ),
      ),
    );

    // The timecode track: one sample, the counter at the first frame, lasting the whole movie.
    let timecodeTrack: Uint8Array = new Uint8Array(0);
    if (timecode) {
      const entry = box(
        'tmcd',
        zeros(6), u16(1),
        // reserved, flags (bit 0 drop frame, bit 1 wraps at 24 hours), timescale, frame duration
        u32(0, (timecode.dropFrame ? 1 : 0) | 2, timescale, frameDuration),
        u8(timecode.timebase, 0),
      );
      timecodeTrack = box(
        'trak',
        trackHeader(TIMECODE_TRACK, false),
        box(
          'mdia',
          mediaHeader,
          handler('tmcd', 'Timecode'),
          box(
            'minf',
            box(
              'gmhd',
              fullBox('gmin', 0, 0, u16(0x40, 0x8000, 0x8000, 0x8000, 0, 0)),
              box('tmcd', fullBox('tcmi', 0, 0, u16(0, 0, 12, 0), u16(0, 0, 0), u16(0xffff, 0xffff, 0xffff), pascal(''))),
            ),
            dataHandler,
            dinf,
            table(
              entry, 1, duration,
              fullBox('stsz', 0, 0, u32(0, 1), u32(4)),
              fullBox('co64', 0, 0, u32(1), numbers(8, dataStart)),
            ),
          ),
        ),
      );
    }

    return box(
      'moov',
      fullBox('mvhd', 0, 0, times, u32(timescale, duration, 0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(timecode ? 3 : 2)),
      video,
      timecodeTrack,
    );
  }
}
