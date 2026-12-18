/**
 * Track geometry for the KML layers page: split the shared stretches of several
 * tracks into pieces, and join pieces into one track. Coordinates are KML's
 * `[lon, lat, alt?]`; distances are metres on a local flat projection, which
 * holds at city and region scale. Ported from the kml4dummies proof of concept.
 */
export type KmlCoord = number[];

export interface TrackPiece {
  coords: KmlCoord[];
  /** Indexes of the input tracks that run along this piece. */
  sources: number[];
}

type XY = [number, number];
interface Line {
  coords: KmlCoord[];
  xy: XY[];
  bbox: [number, number, number, number];
}

const K = Math.PI / 180;
const R = 6371000;

function makeProj(lat0: number): (p: KmlCoord) => XY {
  const cx = Math.cos(lat0 * K) * K * R;
  const cy = K * R;
  return (p) => [p[0]! * cx, p[1]! * cy];
}

function segDist(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return { d: Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)), t };
}

// shortcut: brute force over all segments (bbox-filtered per line); add a grid index if tracks get >50k points.
function nearest(p: XY, lines: Line[], tol: number) {
  let best = { d: Infinity, li: -1, si: -1, t: 0 };
  lines.forEach((ln, li) => {
    const b = ln.bbox;
    if (p[0] < b[0] - tol || p[0] > b[2] + tol || p[1] < b[1] - tol || p[1] > b[3] + tol) return;
    for (let i = 0; i < ln.xy.length - 1; i++) {
      const r = segDist(p, ln.xy[i]!, ln.xy[i + 1]!);
      if (r.d < best.d) best = { d: r.d, li, si: i, t: r.t };
    }
  });
  return best;
}

function mkLine(coords: KmlCoord[], proj: (p: KmlCoord) => XY): Line {
  const xy = coords.map(proj);
  const bbox: Line['bbox'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of xy) {
    bbox[0] = Math.min(bbox[0], p[0]);
    bbox[1] = Math.min(bbox[1], p[1]);
    bbox[2] = Math.max(bbox[2], p[0]);
    bbox[3] = Math.max(bbox[3], p[1]);
  }
  return { coords, xy, bbox };
}

const lerp = (a: KmlCoord, b: KmlCoord, t: number) => a.map((v, i) => v + ((b[i] ?? v) - v) * t);

/** Cuts the piece nearest to `c` where `c` projects onto it; returns the snapped coordinate. */
function splitAt(pieces: Line[], c: KmlCoord, proj: (p: KmlCoord) => XY, tol: number): KmlCoord {
  const n = nearest(proj(c), pieces, tol);
  if (n.d > tol * 2) return c;
  const ln = pieces[n.li]!;
  const q = lerp(ln.coords[n.si]!, ln.coords[n.si + 1]!, n.t);
  const qxy = proj(q);
  const first = ln.xy[0]!;
  const last = ln.xy[ln.xy.length - 1]!;
  if (Math.hypot(qxy[0] - first[0], qxy[1] - first[1]) < tol) return ln.coords[0]!;
  if (Math.hypot(qxy[0] - last[0], qxy[1] - last[1]) < tol) return ln.coords[ln.coords.length - 1]!;
  const left = ln.coords.slice(0, n.si + 1).concat([q]);
  const right = [q].concat(ln.coords.slice(n.si + 1));
  pieces.splice(n.li, 1, mkLine(left, proj), mkLine(right, proj));
  return q;
}

/**
 * Cuts every piece where another piece ends on its middle: a route that leaves
 * a road at C and rejoins it at D, sharing no road between, still splits that
 * road into before C, C to D, and after D, so each stretch can be chosen.
 */
function cutAtEnds(pieces: Line[], proj: (p: KmlCoord) => XY, tol: number) {
  const ends = pieces.flatMap((p) => [p.coords[0]!, p.coords[p.coords.length - 1]!]);
  for (const e of ends) {
    const exy = proj(e);
    // The nearest piece this end lies inside; the piece it ends is near its own end, and left alone.
    let best: { li: number; si: number; t: number; d: number } | undefined;
    pieces.forEach((ln, li) => {
      const n = nearest(exy, [ln], tol);
      if (n.d > tol || (best && best.d <= n.d)) return;
      const q = proj(lerp(ln.coords[n.si]!, ln.coords[n.si + 1]!, n.t));
      const near = (a: XY) => Math.hypot(q[0] - a[0], q[1] - a[1]) < tol;
      if (!near(ln.xy[0]!) && !near(ln.xy[ln.xy.length - 1]!)) best = { li, si: n.si, t: n.t, d: n.d };
    });
    if (!best) continue;
    const { li, si, t } = best;
    const ln = pieces[li]!;
    const q = lerp(ln.coords[si]!, ln.coords[si + 1]!, t);
    pieces.splice(li, 1, mkLine(ln.coords.slice(0, si + 1).concat([q]), proj), mkLine([q].concat(ln.coords.slice(si + 1)), proj));
  }
}

function runs(flags: boolean[]) {
  const out: { s: number; e: number; shared: boolean }[] = [];
  flags.forEach((f, i) => {
    const last = out[out.length - 1];
    if (last && last.shared === f) last.e = i;
    else out.push({ s: i, e: i, shared: f });
  });
  return out;
}

/**
 * Splits tracks where they share a road: every stretch two or more run along
 * becomes one piece, and what is left of each track becomes pieces of its own.
 * `tol` is how close (m) two tracks must be to count as the same road;
 * a shared run shorter than `minShared` (m) is a crossing, not an overlap.
 */
export function splitCommon(tracks: KmlCoord[][], tol = 20, minShared = 150): TrackPiece[] {
  const proj = makeProj(tracks[0]![0]![1]!);
  const pieces: Line[] = [];
  for (const T of tracks) {
    if (T.length < 2) continue;
    if (!pieces.length) {
      pieces.push(mkLine(T.slice(), proj));
      continue;
    }
    const xy = T.map(proj);
    const cum = [0];
    for (let i = 1; i < xy.length; i++) cum.push(cum[i - 1]! + Math.hypot(xy[i]![0] - xy[i - 1]![0], xy[i]![1] - xy[i - 1]![1]));
    const flags = xy.map((p) => nearest(p, pieces, tol).d <= tol);
    // Short "shared" runs are road crossings, not real overlap.
    for (const r of runs(flags)) if (r.shared && cum[r.e]! - cum[r.s]! < minShared) for (let i = r.s; i <= r.e; i++) flags[i] = false;
    // Short "different" gaps inside an overlap are noise.
    for (const r of runs(flags)) if (!r.shared && r.s > 0 && r.e < T.length - 1 && cum[r.e + 1]! - cum[r.s - 1]! < tol * 3) for (let i = r.s; i <= r.e; i++) flags[i] = true;

    const fresh: KmlCoord[][] = [];
    for (const r of runs(flags)) {
      if (r.shared) continue;
      const a = Math.max(0, r.s - 1);
      const b = Math.min(T.length - 1, r.e + 1);
      const seg = T.slice(a, b + 1);
      if (a < r.s) seg[0] = splitAt(pieces, seg[0]!, proj, tol);
      if (b > r.e) seg[seg.length - 1] = splitAt(pieces, seg[seg.length - 1]!, proj, tol);
      fresh.push(seg);
    }
    // A track that starts or ends on an existing piece needs a cut there too.
    if (flags[0]) splitAt(pieces, T[0]!, proj, tol);
    if (flags[T.length - 1]) splitAt(pieces, T[T.length - 1]!, proj, tol);
    for (const s of fresh) pieces.push(mkLine(s, proj));
  }
  cutAtEnds(pieces, proj, tol);

  const originals = tracks.map((t) => mkLine(t, proj));
  return pieces.map((p) => {
    const mid = p.xy[Math.floor(p.xy.length / 2)]!;
    const sources = originals.flatMap((o, i) => (nearest(mid, [o], tol).d <= tol ? [i] : []));
    return { coords: p.coords, sources };
  });
}

/**
 * Cuts a line in two at the place on it nearest `at`, both halves sharing the
 * cut point. Nothing to cut (undefined) when that place is within `minEnd` m
 * of either end.
 */
export function cutLine(coords: KmlCoord[], at: KmlCoord, minEnd = 1): [KmlCoord[], KmlCoord[]] | undefined {
  if (coords.length < 2) return undefined;
  const proj = makeProj(coords[0]![1]!);
  const ln = mkLine(coords, proj);
  const n = nearest(proj(at), [ln], Infinity);
  if (n.li < 0) return undefined;
  const q = lerp(coords[n.si]!, coords[n.si + 1]!, n.t);
  const qxy = proj(q);
  const far = (p: XY) => Math.hypot(qxy[0] - p[0], qxy[1] - p[1]) >= minEnd;
  if (!far(ln.xy[0]!) || !far(ln.xy[ln.xy.length - 1]!)) return undefined;
  return [coords.slice(0, n.si + 1).concat([q]), [q].concat(coords.slice(n.si + 1))];
}

/** Chains pieces in the given order, flipping each one so its ends meet. */
export function joinPieces(list: KmlCoord[][]): KmlCoord[] {
  const proj = makeProj(list[0]![0]![1]!);
  const d = (a: KmlCoord, b: KmlCoord) => {
    const p = proj(a);
    const q = proj(b);
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  };
  let out = list[0]!.slice();
  for (let k = 1; k < list.length; k++) {
    let nx = list[k]!.slice();
    if (k === 1) {
      const ends = [nx[0]!, nx[nx.length - 1]!];
      if (Math.min(...ends.map((e) => d(out[0]!, e))) < Math.min(...ends.map((e) => d(out[out.length - 1]!, e)))) out.reverse();
    }
    const end = out[out.length - 1]!;
    if (d(end, nx[nx.length - 1]!) < d(end, nx[0]!)) nx.reverse();
    if (d(end, nx[0]!) < 1) nx = nx.slice(1);
    out = out.concat(nx);
  }
  return out;
}
