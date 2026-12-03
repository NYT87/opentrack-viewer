import { describe, expect, it } from 'vitest';
import { deviceLine, trackSessionStats } from './trackSessionStats';
import { timeLaps } from '../domain/laps/timing';
import { timingSamples } from '../domain/laps/crossings';
import { NORTH_LINE, SOUTH_LINE, activityFromSamples, circuitSamples } from '../test/helpers/lapRoute';

/** AV-1401 (TD-115). The Track session's header figures on a known session. */
describe('the session header figures (AV-1401)', () => {
  const activity = activityFromSamples(circuitSamples({ speeds: [20, 24, 22] }), 'motorsport');
  const result = timeLaps(timingSamples(activity.points), { mode: 'circuit', start: NORTH_LINE, sectors: [SOUTH_LINE] });
  const figures = (stats: ReturnType<typeof trackSessionStats>) => Object.fromEntries(stats.map((stat) => [stat.key, stat.value]));

  it('counts the timed laps of all, and gives the best, the theoretical best, the top speed and the precision', () => {
    const stats = figures(trackSessionStats(activity, result, 45 / 3.6, 'metric'));
    // An out lap, three laps and an in lap: three timed of five.
    expect(stats.laps).toBe('3 timed of 5');
    expect(stats.bestLap).toMatch(/^0:\d\d\.\d{3}$/);
    expect(stats.theoreticalBest).toMatch(/^0:\d\d\.\d{3}$/);
    expect(stats.topSpeed).toBe('45.0 km/h');
    expect(stats.precision).toBe('±0.05 s at 10 Hz');
    expect(stats).not.toHaveProperty('device');
  });

  it('leaves the theoretical best out without sectors, and says why a figure is missing', () => {
    const plain = timeLaps(timingSamples(activity.points), { mode: 'circuit', start: NORTH_LINE, sectors: [] });
    const stats = trackSessionStats(activity, plain, undefined, 'imperial');
    expect(stats.map((stat) => stat.key)).not.toContain('theoreticalBest');
    expect(stats.find((stat) => stat.key === 'topSpeed')).toMatchObject({ value: '—', missingReason: 'No speed recorded' });
    const none = trackSessionStats(activity, { laps: [], bestSectors: [] }, undefined, 'metric');
    expect(none.find((stat) => stat.key === 'laps')?.missingReason).toBe('No laps timed');
  });

  it('names the device where the file does, never an identifier', () => {
    expect(deviceLine({ manufacturer: 'Racelogic', model: 'VBOX Sport', serialNumber: '123456' })).toBe('Racelogic VBOX Sport');
    expect(deviceLine({ name: 'DriftBox' })).toBe('DriftBox');
    expect(deviceLine(undefined)).toBeUndefined();
    const withDevice = { ...activity, metadata: { ...activity.metadata, device: { name: 'DriftBox' } } };
    expect(figures(trackSessionStats(withDevice, result, undefined, 'metric')).device).toBe('DriftBox');
  });
});
