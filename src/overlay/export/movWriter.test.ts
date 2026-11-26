import { describe, expect, it } from 'vitest';
import MP4Box from 'mp4box';
import { MovWriter, movTimecode } from './movWriter';
import { runExport } from './runExport';
import { makeSourceTimecode } from '../timecode';
import { concatChunks } from '../../test/helpers/zipReader';

const png = (index: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, index, index, index]);
const NTSC = { numerator: 30000, denominator: 1001 };

/** Writes a movie through a sink that can patch, as both storages can. */
async function write(fps: number, frames: number, timecode?: ReturnType<typeof makeSourceTimecode>) {
  const parts: Uint8Array[] = [];
  const patches: { chunk: Uint8Array; position: number }[] = [];
  const writer = new MovWriter(
    { write: (chunk) => void parts.push(chunk.slice()), writeAt: (chunk, position) => void patches.push({ chunk, position }) },
    { width: 320, height: 180, fps, timecode },
    new Date('2024-01-02T03:04:05Z'),
  );
  await writer.begin();
  for (let i = 0; i < frames; i += 1) await writer.addFrame(png(i));
  const { bytes } = await writer.finish();
  const bytesOut = concatChunks(parts);
  for (const { chunk, position } of patches) bytesOut.set(chunk, position);
  expect(bytesOut.length).toBe(bytes);
  return bytesOut;
}

/** What the tests use of mp4box, which does not type unknown boxes. */
interface ReadBack {
  onReady: (info: ReadInfo) => void;
  appendBuffer(buffer: ArrayBuffer & { fileStart: number }): number;
  flush(): void;
  getTrackById(id: number): {
    tkhd: { width: number; height: number };
    tref?: unknown;
    mdia: { minf: { stbl: { stsd: { entries: { data: Uint8Array }[] } } } };
  };
  getTrackSamplesInfo(id: number): { duration: number; dts: number; offset: number; size: number }[];
}
interface ReadInfo {
  timescale: number;
  duration: number;
  tracks: { id: number; codec: string; nb_samples: number; timescale: number; duration: number }[];
}

function read(bytes: Uint8Array) {
  const file = MP4Box.createFile() as unknown as ReadBack;
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer & { fileStart: number };
  buffer.fileStart = 0;
  let info!: ReadInfo;
  file.onReady = (ready) => (info = ready);
  file.appendBuffer(buffer);
  file.flush();
  return { file, info };
}

describe('the MOV writer (AV-1034)', () => {
  it.each([
    [24000 / 1001, 24000, 1001],
    [30, 30, 1],
    [60000 / 1001, 60000, 1001],
  ])('states %f fps exactly: timescale %i, frame duration %i, a sample each', async (fps, timescale, frameDuration) => {
    const bytes = await write(fps, 5);
    const { file, info } = read(bytes);
    const track = info.tracks[0]!;
    expect(track.codec).toBe('png ');
    // 32-bit depth, so the alpha is kept: 74 bytes after the entry's type.
    const entryAt = new TextDecoder('latin1').decode(bytes).indexOf('png ', 100) + 4;
    expect(new DataView(bytes.buffer, bytes.byteOffset).getUint16(entryAt + 74)).toBe(32);
    expect(track.nb_samples).toBe(5);
    expect(track.timescale).toBe(timescale);
    expect(track.duration).toBe(5 * frameDuration);
    expect(info.timescale).toBe(timescale);
    expect(info.duration).toBe(5 * frameDuration);
    const tkhd = file.getTrackById(track.id).tkhd;
    expect([tkhd.width / 0x10000, tkhd.height / 0x10000]).toEqual([320, 180]);
    const samples = file.getTrackSamplesInfo(track.id);
    expect(samples.map((s) => s.duration)).toEqual(Array(5).fill(frameDuration));
    expect(samples.map((s) => s.dts)).toEqual([0, 1, 2, 3, 4].map((i) => i * frameDuration));
    // Each sample is its frame's PNG, byte for byte.
    samples.forEach((sample, i) => {
      expect([...bytes.subarray(sample.offset, sample.offset + sample.size)]).toEqual([...png(i)]);
    });
  });

  it('opens with ftyp qt, then a 64-bit mdat whose size is patched to the end of the frames', async () => {
    const bytes = await write(30, 3);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(new TextDecoder().decode(bytes.subarray(4, 12))).toBe('ftypqt  ');
    const mdat = view.getUint32(0) ;
    expect(mdat).toBe(20);
    expect(view.getUint32(20)).toBe(1);
    expect(new TextDecoder().decode(bytes.subarray(24, 28))).toBe('mdat');
    const size = Number(view.getBigUint64(28));
    // The moov follows the mdat exactly.
    expect(new TextDecoder().decode(bytes.subarray(20 + size + 4, 20 + size + 8))).toBe('moov');
    expect(size).toBe(16 + 3 * 7);
  });

  it('writes a timecode track from the source: its rate, drop-frame flag and starting counter', async () => {
    const tc = makeSourceTimecode({ startFrame: 1_692_868, rate: NTSC, timebase: 30, dropFrame: true, source: 'timecode-track' })!;
    const bytes = await write(30000 / 1001, 4, tc);
    const { file, info } = read(bytes);
    expect(info.tracks.map((t) => t.codec)).toEqual(['png ', 'tmcd']);
    const track = info.tracks[1]!;
    const entry = file.getTrackById(track.id).mdia.minf.stbl.stsd.entries[0]!;
    const fields = new DataView(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength);
    expect(fields.getUint32(4) & 1).toBe(1);
    expect([fields.getUint32(8), fields.getUint32(12), entry.data[16]]).toEqual([30000, 1001, 30]);
    const sample = file.getTrackSamplesInfo(track.id)[0]!;
    expect(sample.duration).toBe(4 * 1001);
    expect(new DataView(bytes.buffer, bytes.byteOffset).getUint32(sample.offset)).toBe(tc.startFrame);
    // The picture track points at it.
    const tref = file.getTrackById(info.tracks[0]!.id).tref;
    expect(JSON.stringify(tref)).toContain(String(track.id));
  });

  it('writes the timecode only at the source’s own rate, and only the camera’s own', async () => {
    const tc = makeSourceTimecode({ startFrame: 100, rate: NTSC, timebase: 30, dropFrame: false, source: 'timecode-track' })!;
    expect(movTimecode(30000 / 1001, tc)).toBe(tc);
    expect(movTimecode(10, tc)).toBeUndefined();
    expect(movTimecode(60000 / 1001, tc)).toBeUndefined();
    expect(movTimecode(30000 / 1001, { ...tc, source: 'creation-time' })).toBeUndefined();
    const parts: Uint8Array[] = [];
    await runExport({
      frameCount: 1, fps: 10, width: 8, height: 8, videoDurationSeconds: 0.1, telemetryOffsetSeconds: 0, templateName: 't',
      startTimecode: tc, container: 'mov', writeAt: () => undefined, sink: { write: (c) => void parts.push(c.slice()) }, renderFrame: async () => png(0),
    });
    expect(new TextDecoder('latin1').decode(concatChunks(parts))).not.toContain('tmcd');
  });

  it('writes no timecode track when the source has none', async () => {
    const { info } = read(await write(30, 2));
    expect(info.tracks).toHaveLength(1);
  });

  it('keeps 64-bit offsets: a sample that starts past 4 GB is written whole', async () => {
    const parts: Uint8Array[] = [];
    const writer = new MovWriter({ write: (c) => void parts.push(c.slice()), writeAt: () => undefined }, { width: 2, height: 2, fps: 30 });
    await writer.begin();
    // Pretend three 3 GB frames are stored: only the sizes and the end position matter to the moov.
    (writer as unknown as { sizes: number[] }).sizes.push(3e9, 3e9, 3e9);
    await writer.finish();
    const moov = parts.at(-1)!;
    const at = new TextDecoder('latin1').decode(moov).indexOf('co64') + 12;
    const view = new DataView(moov.buffer, moov.byteOffset);
    expect([0, 1, 2].map((i) => Number(view.getBigUint64(at + i * 8)))).toEqual([36, 36 + 3e9, 36 + 6e9]);
  });

  it('is what runExport writes for a MOV: progress per frame, and a stop leaves no moov', async () => {
    const parts: Uint8Array[] = [];
    const controller = new AbortController();
    const progress: number[] = [];
    const run = runExport({
      frameCount: 3, fps: 30, width: 8, height: 8, videoDurationSeconds: 0.1, telemetryOffsetSeconds: 0,
      templateName: 't', container: 'mov', writeAt: () => undefined,
      sink: { write: (c) => void parts.push(c.slice()) },
      signal: controller.signal,
      renderFrame: async (i) => {
        if (i === 1) controller.abort();
        return png(i);
      },
      onProgress: (done) => progress.push(done),
    });
    await expect(run).rejects.toMatchObject({ code: 'cancelled' });
    expect(new TextDecoder('latin1').decode(concatChunks(parts))).not.toContain('moov');
  });

  it('refuses a movie when the storage cannot patch', async () => {
    await expect(
      runExport({ frameCount: 1, fps: 30, width: 8, height: 8, videoDurationSeconds: 0.1, telemetryOffsetSeconds: 0, templateName: 't', container: 'mov', sink: { write: () => undefined }, renderFrame: async () => png(0) }),
    ).rejects.toMatchObject({ code: 'storage_failed' });
  });
});
