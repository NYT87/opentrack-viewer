import { hasDisplayableDevice, type Activity } from '../domain/activity';
import type { TimingResult } from '../domain/laps/timing';
import { MISSING, formatLapTime, formatSpeed, type UnitSystem } from '../domain/units';
import { formatPrecision } from './LapTimingPanel';
import type { Stat } from './summaryStats';

/** The device as a line: its maker and model where it states them, else what wrote the file. Never an identifier. */
export function deviceLine(device: Activity['metadata']['device']): string | undefined {
  if (!hasDisplayableDevice(device)) return undefined;
  const line = [device.manufacturer, device.model ?? device.product].filter(Boolean).join(' ');
  return line || device.name || undefined;
}

/**
 * AV-1401 (TD-115). The Track session's header figures: laps (timed of all), best lap, the theoretical best where
 * sectors give one, top speed, how closely the times are good to, and the device where the file says (the sport is the page's own choice beside them).
 * A figure the file cannot give is a dash with the reason; the theoretical best and the device are left out then.
 */
export function trackSessionStats(
  activity: Activity,
  result: TimingResult,
  topSpeed: number | undefined,
  units: UnitSystem,
): Stat[] {
  const timed = result.laps.filter((lap) => lap.seconds !== undefined).length;
  const best = result.bestLap === undefined ? undefined : result.laps[result.bestLap]?.seconds;
  const device = deviceLine(activity.metadata.device);
  return [
    { key: 'laps', label: 'Laps', value: result.laps.length > 0 ? `${timed} timed of ${result.laps.length}` : MISSING, missingReason: 'No laps timed' },
    { key: 'bestLap', label: 'Best lap', value: formatLapTime(best), missingReason: 'No lap timed' },
    ...(result.theoreticalBest === undefined ? [] : [{ key: 'theoreticalBest', label: 'Theoretical best', value: formatLapTime(result.theoreticalBest) }]),
    { key: 'topSpeed', label: 'Top speed', value: formatSpeed(topSpeed, units), missingReason: 'No speed recorded' },
    { key: 'precision', label: 'Timing precision', value: result.precision ? formatPrecision(result.precision) : MISSING, missingReason: 'No times to place' },
    ...(device ? [{ key: 'device', label: 'Device', value: device }] : []),
  ];
}
