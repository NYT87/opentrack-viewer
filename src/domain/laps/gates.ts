import { toValidCoordinate } from '../activity';

/**
 * AV-1303 (TD-111). A timing line across the track: the two ends the reader placed. Sector lines, a
 * start/finish line and a finish line are all gates; what a gate means is decided by where it is used.
 */
export interface LatLon {
  lat: number;
  lon: number;
}

export interface Gate {
  a: LatLon;
  b: LatLon;
}

/** Sector lines a set may carry. */
export const MAX_SECTOR_LINES = 8;

const RAD = Math.PI / 180;
const EARTH_RADIUS_METERS = 6_371_008.8;

/** A longitude difference brought into [-180, 180], so a line over the antimeridian is short, not a world wide. */
export function wrapLonDelta(delta: number): number {
  return ((((delta + 180) % 360) + 360) % 360) - 180;
}

/** Both ends real coordinates, and not the same place (a line with no length crosses nothing). */
export function isGate(value: unknown): value is Gate {
  const gate = value as Gate | undefined;
  const a = toValidCoordinate(gate?.a?.lat, gate?.a?.lon);
  const b = toValidCoordinate(gate?.b?.lat, gate?.b?.lon);
  return a !== undefined && b !== undefined && (a.lat !== b.lat || a.lon !== b.lon);
}

/**
 * A flat projection around a gate's middle, in metres (equirectangular). The longitude is taken
 * relative to the middle and wrapped, so a gate (and the route near it) across the antimeridian is
 * flat too; the scale floor keeps a gate at a pole finite instead of dividing by zero.
 */
export function projectorFor(gate: Gate): (point: LatLon) => { x: number; y: number } {
  const midLat = (gate.a.lat + gate.b.lat) / 2;
  const midLon = gate.a.lon + wrapLonDelta(gate.b.lon - gate.a.lon) / 2;
  const scale = Math.max(Math.cos(midLat * RAD), 1e-6);
  return (point) => ({
    x: wrapLonDelta(point.lon - midLon) * RAD * EARTH_RADIUS_METERS * scale,
    y: (point.lat - midLat) * RAD * EARTH_RADIUS_METERS,
  });
}

/** The length of a gate in metres, for the list beside each line. */
export function gateLengthMeters(gate: Gate): number {
  const project = projectorFor(gate);
  const a = project(gate.a);
  const b = project(gate.b);
  return Math.hypot(b.x - a.x, b.y - a.y);
}
