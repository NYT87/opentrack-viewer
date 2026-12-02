import type { Activity } from '../../domain/activity';
import type { TimingSample } from '../../domain/laps/crossings';
import type { Gate } from '../../domain/laps/gates';
import { makeActivity } from './activity';

export const T0 = Date.UTC(2024, 0, 1, 10);
const R = 80;
const M_PER_DEG = 111_320;

/** A place on the 80 m circle centred on 40.0, -3.0, `angle` radians clockwise from north. */
export function onCircle(angle: number): { lat: number; lon: number } {
  return {
    lat: 40 + (R * Math.cos(angle)) / M_PER_DEG,
    lon: -3 + (R * Math.sin(angle)) / (M_PER_DEG * Math.cos((40 * Math.PI) / 180)),
  };
}

/** A line from the circle's centre to well north of its north point: crossed once a lap, going east. */
export const NORTH_LINE: Gate = { a: { lat: 40, lon: -3 }, b: { lat: 40.0012, lon: -3 } };
/** A line from the centre due east: the east point, a quarter lap later. */
export const EAST_LINE: Gate = { a: { lat: 40, lon: -3 }, b: { lat: 40, lon: -2.9985 } };
/** A line from the centre due south: the half lap point. */
export const SOUTH_LINE: Gate = { a: { lat: 40, lon: -3 }, b: { lat: 39.9988, lon: -3 } };

/**
 * Samples driven clockwise round the circle from `startAngle` (radians from north, negative = before
 * the north line) to `endAngle`, at `hz`, at the speed `speeds[lap]` (m/s) of the lap the car is in
 * (laps count from the north line; before it is lap 0's speed).
 */
export function circuitSamples(options: { speeds: number[]; hz?: number; startAngle?: number; endAngle?: number; segmentAt?: number; speedAt?: (theta: number) => number }): TimingSample[] {
  const { speeds, hz = 10, startAngle = -Math.PI / 2, endAngle = 2 * Math.PI * speeds.length + Math.PI / 2 } = options;
  const samples: TimingSample[] = [];
  let theta = startAngle;
  for (let i = 0; theta <= endAngle; i += 1) {
    const turn = Math.max(0, Math.floor(theta / (2 * Math.PI)));
    samples.push({ ...onCircle(theta), time: T0 + Math.round((i * 1000) / hz), segment: options.segmentAt !== undefined && i >= options.segmentAt ? 1 : 0 });
    theta += (options.speedAt?.(theta) ?? speeds[turn] ?? speeds.at(-1)!) / R / hz;
  }
  return samples;
}

export function activityFromSamples(samples: TimingSample[], sport?: 'motorsport', laps?: Activity['laps']): Activity {
  const base = makeActivity(
    samples.map((sample) => ({ lat: sample.lat, lon: sample.lon, time: new Date(sample.time), segmentIndex: sample.segment })),
  );
  return { ...base, id: `lap-test-${samples.length}`, metadata: { ...base.metadata, ...(sport ? { sport } : {}) }, laps };
}

/**
 * AV-1304. Three laps of the circle by the lines `NORTH_LINE` (start) and `SOUTH_LINE` (a sector), with every motorsport
 * channel recorded, so the overlay's lap and motorsport components all have data. Lap 2 is the quickest.
 */
export const MOTORSPORT_LINES = { mode: 'circuit' as const, start: NORTH_LINE, sectors: [SOUTH_LINE] };
export function motorsportRun(drop: (keyof Activity['points'][number])[] = []): Activity {
  const samples = circuitSamples({ speeds: [18, 22, 20] });
  const activity = makeActivity(
    samples.map((sample, i) => {
      const point: Partial<Activity['points'][number]> = {
        lat: sample.lat,
        lon: sample.lon,
        time: new Date(sample.time),
        engineRpm: 4000 + 3000 * Math.abs(Math.sin(i / 40)),
        gear: 2 + (i % 4),
        throttlePercent: 50 + 50 * Math.sin(i / 25),
        brakeBar: i % 50 < 10 ? 30 : 0,
        brakeOn: i % 50 < 10,
        steeringDegrees: 40 * Math.sin(i / 30),
        lateralG: Math.sin(i / 30),
        longitudinalG: 0.8 * Math.cos(i / 30),
        };
      for (const key of drop) delete point[key];
      return point;
    }),
  );
  return { ...activity, id: 'motorsport-run', metadata: { ...activity.metadata, sport: 'motorsport' } };
}
