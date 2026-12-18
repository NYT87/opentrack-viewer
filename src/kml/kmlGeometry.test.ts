import { describe, expect, it } from 'vitest';
import { cutLine, joinPieces, splitCommon } from './kmlGeometry';

const pt = (x: number, y: number) => [130 + x * 0.001, 32.7 + y * 0.001, 0];
/** A polyline through grid points, 10 samples per leg. */
const line = (pts: [number, number][]) => {
  const out: number[][] = [];
  for (let i = 0; i < pts.length - 1; i++)
    for (let s = 0; s < 10; s++)
      out.push(pt(pts[i]![0] + ((pts[i + 1]![0] - pts[i]![0]) * s) / 10, pts[i]![1] + ((pts[i + 1]![1] - pts[i]![1]) * s) / 10));
  out.push(pt(...pts[pts.length - 1]!));
  return out;
};

describe('splitCommon / joinPieces', () => {
  // m -> n -> r and m -> n -> s share m -> n.
  const A = line([[0, 0], [5, 0], [10, 0]]);
  const B = line([[0, 0], [5, 0], [5, 5]]);

  it('cuts two tracks into their shared piece and one piece each', () => {
    const pieces = splitCommon([A, B], 20);
    expect(pieces).toHaveLength(3);
    expect(pieces.filter((p) => p.sources.length === 2)).toHaveLength(1);
  });

  it('joins pieces back into a track that reaches both ends', () => {
    const pieces = splitCommon([A, B], 20);
    const common = pieces.find((p) => p.sources.length === 2)!;
    const ns = pieces.find((p) => p.sources.length === 1 && p.sources[0] === 1)!;
    const built = joinPieces([ns.coords, common.coords]);
    const ends = [built[0]!, built[built.length - 1]!];
    expect(ends.some((c) => Math.abs(c[0]! - 130) < 1e-6)).toBe(true);
    expect(ends.some((c) => Math.abs(c[1]! - 32.705) < 1e-6)).toBe(true);
  });

  it('cuts a road into three where another route leaves it at C and rejoins it at D, picked in either order', () => {
    // Main road west to east; a detour leaves at x=3, loops north, and rejoins at x=7, sharing no road.
    const main = line([[0, 0], [10, 0]]);
    const detour = line([[3, 0], [3, 4], [7, 4], [7, 0]]);
    for (const tracks of [[main, detour], [detour, main]]) {
      const pieces = splitCommon(tracks, 20);
      const mainIndex = tracks.indexOf(main);
      const onMain = pieces.filter((p) => p.sources.length === 1 && p.sources[0] === mainIndex);
      expect(onMain).toHaveLength(3);
      const xs = onMain.map((p) => [p.coords[0]![0]!, p.coords[p.coords.length - 1]![0]!].sort()).sort((a, b) => a[0]! - b[0]!);
      expect(xs.map(([a, b]) => [Math.round((a! - 130) * 1000), Math.round((b! - 130) * 1000)])).toEqual([[0, 3], [3, 7], [7, 10]]);
      expect(pieces).toHaveLength(4);
    }
  });

  it('cuts a line in two at the place nearest a press, and not at its ends', () => {
    const road = line([[0, 0], [10, 0]]);
    const [first, second] = cutLine(road, pt(4.03, 0.2))!;
    expect(first.at(-1)).toEqual(second[0]);
    expect(Math.round((first.at(-1)![0]! - 130) * 100000)).toBe(403);
    expect(first.length + second.length).toBe(road.length + 2);
    expect(cutLine(road, pt(-1, 0))).toBeUndefined();
    expect(cutLine(road, pt(10, 0))).toBeUndefined();
  });
});
