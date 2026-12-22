import { describe, expect, it, vi } from 'vitest';
import { pickedLinesToActivity } from '../kml/kmlActivity';
import { EMPTY_PROJECT, addTrackFile } from '../kml/kmlLayers';
import { fillElevations, lookUpElevations } from './terrainElevation';

/** A tile whose height is `at(x)` metres in pixel column x. */
const tile = (at: (x: number) => number) => {
  const data = new Uint8ClampedArray(256 * 256 * 4);
  for (let i = 0; i < 256 * 256; i += 1) {
    const value = at(i % 256) + 32768;
    data.set([Math.floor(value / 256), Math.floor(value % 256), Math.floor((value % 1) * 256), 255], i * 4);
  }
  return data;
};
const signal = new AbortController().signal;

describe('elevations from terrain tiles', () => {
  it('asks for the tile a place is in, once, and reads between its pixels', async () => {
    const load = vi.fn(async (_url: string) => tile((x) => x * 10));
    // 0° east is the left edge of tile 4096 at zoom 13; a pixel is 360 / (256 · 2^13) degrees.
    const px = 360 / (256 * 2 ** 13);
    const heights = await lookUpElevations([{ lat: 51.5, lon: px * 10.5 }, { lat: 51.5, lon: px * 11 }, { lat: 51.5, lon: 0 }], signal, load);
    expect(heights).toEqual([100, 105, 0]);
    expect(load.mock.calls.map(([url]) => url)).toEqual(['https://elevation-tiles-prod.s3.amazonaws.com/terrarium/13/4096/2724.png']);
  });

  it('reads a height below the sea, the antimeridian and the poles', async () => {
    const places = [{ lat: 0, lon: 180 }, { lat: 90, lon: -180 }, { lat: -90, lon: 0 }];
    expect(await lookUpElevations(places, signal, async () => tile(() => -12.5))).toEqual([-12.5, -12.5, -12.5]);
  });

  it('takes coarser tiles for a long track, rather than hundreds', async () => {
    const load = vi.fn(async (_url: string) => tile(() => 5));
    const places = Array.from({ length: 2000 }, (_, i) => ({ lat: 45, lon: i / 100 }));
    await lookUpElevations(places, signal, load);
    expect(load.mock.calls.length).toBeLessThanOrEqual(100);
    expect(load.mock.calls.length).toBeGreaterThan(40);
  });

  it('fills only the points with no height; a line all at 0 has none, a 0 among others is one', async () => {
    const p = addTrackFile(EMPTY_PROJECT, 'a.kml', 'A', [
      [[0, 50, 0], [0.001, 50, 0]],
      [[0.002, 50, 7], [0.003, 50, 0]],
    ]);
    const activity = pickedLinesToActivity(p, p.layers[0]!.features.map((f) => f.id))!;
    expect(activity.points.map((x) => x.elevationMeters)).toEqual([undefined, undefined, 7, 0]);
    const filled = await fillElevations(activity, signal, async () => tile(() => 30));
    expect(filled.points.map((x) => x.elevationMeters)).toEqual([30, 30, 7, 0]);
    expect(filled.derived?.maxElevationMeters).toBe(30);
  });

  it('fails as a whole when a tile does', async () => {
    await expect(lookUpElevations([{ lat: 1, lon: 1 }], signal, async () => { throw new Error('404'); })).rejects.toThrow('404');
  });
});
