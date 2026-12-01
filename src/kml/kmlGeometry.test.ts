import { describe, expect, it } from 'vitest';
import { joinPieces, splitCommon } from './kmlGeometry';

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
});
