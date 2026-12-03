/**
 * Display formatting. The app is metric-first (open question §17 resolved:
 * metric default, with a unit system switch available per session).
 */
export type UnitSystem = 'metric' | 'imperial';

export const METERS_PER_MILE = 1609.344;
export const METERS_PER_FOOT = 0.3048;

/** Placeholder shown wherever a value is genuinely absent (AV-404). */
export const MISSING = '—';

/** Converts a raw elevation to the display unit, for axis ticks and the like. */
export function toDisplayElevation(meters: number, units: UnitSystem): number {
  return units === 'imperial' ? meters / METERS_PER_FOOT : meters;
}

export function elevationUnitLabel(units: UnitSystem): string {
  return units === 'imperial' ? 'ft' : 'm';
}

export function formatDistance(meters: number | undefined, units: UnitSystem = 'metric'): string {
  if (!Number.isFinite(meters)) return MISSING;
  const value = meters as number;
  if (units === 'imperial') {
    const miles = value / METERS_PER_MILE;
    return miles < 0.1 ? `${Math.round(value / METERS_PER_FOOT)} ft` : `${miles.toFixed(2)} mi`;
  }
  // Rounded first, so 999.6 m reads "1.00 km" and not "1000 m".
  return Math.round(value) < 1000 ? `${Math.round(value)} m` : `${(value / 1000).toFixed(2)} km`;
}

/**
 * A distance written in the unit a whole scale is written in, so an axis reads
 * "0.00 km … 1.20 km" rather than "0 m … 1.20 km": the scale's largest value
 * picks the unit, and every label on it follows.
 */
export function formatDistanceOnScale(
  meters: number,
  scaleMaxMeters: number,
  units: UnitSystem = 'metric',
): string {
  if (!Number.isFinite(meters)) return MISSING;
  if (units === 'imperial') {
    return scaleMaxMeters / METERS_PER_MILE < 0.1
      ? `${Math.round(meters / METERS_PER_FOOT)} ft`
      : `${(meters / METERS_PER_MILE).toFixed(2)} mi`;
  }
  return Math.round(scaleMaxMeters) < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(2)} km`;
}

export function formatElevation(meters: number | undefined, units: UnitSystem = 'metric'): string {
  if (!Number.isFinite(meters)) return MISSING;
  const value = meters as number;
  return units === 'imperial'
    ? `${Math.round(value / METERS_PER_FOOT)} ft`
    : `${Math.round(value)} m`;
}

/** Formats a duration as H:MM:SS, or M:SS when under an hour. */
export function formatDuration(seconds: number | undefined): string {
  if (!Number.isFinite(seconds) || (seconds as number) < 0) return MISSING;
  const total = Math.round(seconds as number);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

/** Local-time rendering; the file's own timestamps are never sent anywhere. */
export function formatDateTime(
  date: Date | undefined,
  /** Seconds, for two times that would otherwise read the same (a short section). */
  { seconds = false }: { seconds?: boolean } = {},
): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: seconds ? 'medium' : 'short',
  }).format(date);
}

/**
 * Pace is stored as seconds per kilometre — metric-based like every other
 * domain value — and converted only for display.
 */
export function toDisplayPace(secondsPerKm: number, units: UnitSystem): number {
  return units === 'imperial' ? (secondsPerKm * METERS_PER_MILE) / 1000 : secondsPerKm;
}

export function paceUnitLabel(units: UnitSystem): string {
  return units === 'imperial' ? '/mi' : '/km';
}

/** Formats pace as M:SS per unit distance, the convention runners expect. */
export function formatPace(
  secondsPerKm: number | undefined,
  units: UnitSystem = 'metric',
): string {
  if (!Number.isFinite(secondsPerKm) || (secondsPerKm as number) <= 0) return MISSING;
  const perUnit = toDisplayPace(secondsPerKm as number, units);
  const total = Math.round(perUnit);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')} ${paceUnitLabel(units)}`;
}

/** Temperature is stored in Celsius and converted only for display. */
export function toDisplayTemperature(celsius: number, units: UnitSystem): number {
  return units === 'imperial' ? celsius * (9 / 5) + 32 : celsius;
}

export function temperatureUnitLabel(units: UnitSystem): string {
  return units === 'imperial' ? '\u00b0F' : '\u00b0C';
}

export function formatTemperature(
  celsius: number | undefined,
  units: UnitSystem = 'metric',
): string {
  if (!Number.isFinite(celsius)) return MISSING;
  const value = Math.round(toDisplayTemperature(celsius as number, units));
  return `${value} ${temperatureUnitLabel(units)}`;
}

/** Speed is stored in metres per second and converted only for display. */
export function toDisplaySpeed(metersPerSecond: number, units: UnitSystem): number {
  return units === 'imperial'
    ? (metersPerSecond * 3600) / METERS_PER_MILE
    : (metersPerSecond * 3600) / 1000;
}

export function speedUnitLabel(units: UnitSystem): string {
  return units === 'imperial' ? 'mph' : 'km/h';
}

export function formatSpeed(
  metersPerSecond: number | undefined,
  units: UnitSystem = 'metric',
): string {
  if (!Number.isFinite(metersPerSecond)) return MISSING;
  return `${toDisplaySpeed(metersPerSecond as number, units).toFixed(1)} ${speedUnitLabel(units)}`;
}

/**
 * AV-1025. The rate of ascent in metres per second, as the metres (or feet) a minute, signed: "+18 m/min",
 * "-6 m/min", "0 m/min". A rate that rounds to nothing reads 0 with no sign. `decimals` defaults to none.
 */
export function formatVerticalSpeed(metersPerSecond: number | undefined, units: UnitSystem = 'metric', decimals: 0 | 1 | 2 = 0): string {
  if (!Number.isFinite(metersPerSecond)) return MISSING;
  const perMinute = toDisplayElevation((metersPerSecond as number) * 60, units);
  const rounded = Number(perMinute.toFixed(decimals));
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${Math.abs(rounded).toFixed(decimals)} ${elevationUnitLabel(units)}/min`;
}

export const PSI_PER_BAR = 14.5037738;

/** AV-1301 (TD-109). Brake pressure is stored in bar and converted only for display. */
export function toDisplayBrakePressure(bar: number, units: UnitSystem): number {
  return units === 'imperial' ? bar * PSI_PER_BAR : bar;
}

export function brakePressureUnitLabel(units: UnitSystem): string {
  return units === 'imperial' ? 'psi' : 'bar';
}

export function formatBrakePressure(bar: number | undefined, units: UnitSystem = 'metric'): string {
  if (!Number.isFinite(bar)) return MISSING;
  const shown = toDisplayBrakePressure(bar as number, units);
  return `${units === 'imperial' ? Math.round(shown) : shown.toFixed(1)} ${brakePressureUnitLabel(units)}`;
}

/** AV-1301. Revolutions per minute, whole. The same in both unit systems. */
export function formatRpm(rpm: number | undefined): string {
  return Number.isFinite(rpm) ? `${Math.round(rpm as number)} rpm` : MISSING;
}

/** AV-1301. A gear as the driver says it: R, N, 1, 2... */
export function formatGear(gear: number | undefined): string {
  if (!Number.isFinite(gear)) return MISSING;
  const whole = Math.round(gear as number);
  return whole < 0 ? 'R' : whole === 0 ? 'N' : String(whole);
}

export function formatThrottle(percent: number | undefined): string {
  return Number.isFinite(percent) ? `${Math.round(percent as number)}%` : MISSING;
}

export function formatBrakeSwitch(on: boolean | undefined): string {
  return typeof on === 'boolean' ? (on ? 'On' : 'Off') : MISSING;
}

/** AV-1301. Steering in degrees with its side: "12° R", "8° L", "0°" (positive is right). */
export function formatSteering(degrees: number | undefined): string {
  if (!Number.isFinite(degrees)) return MISSING;
  const whole = Math.round(degrees as number);
  return `${Math.abs(whole)}°${whole > 0 ? ' R' : whole < 0 ? ' L' : ''}`;
}

/** AV-1301. G with one decimal and a sign: "+0.8 g", "-1.2 g", "0.0 g" (positive is right and forwards). */
export function formatG(g: number | undefined): string {
  if (!Number.isFinite(g)) return MISSING;
  const rounded = Number((g as number).toFixed(1));
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : ''}${Math.abs(rounded).toFixed(1)} g`;
}

/** AV-1303. M:SS.mmm, or H:MM:SS.mmm: a lap time to the millisecond (the viewer's lap list and the overlay's lap timer). */
export function formatLapTime(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return MISSING;
  const total = Math.round(seconds * 1000);
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const rest = (total % 60_000) / 1000;
  const secs = rest.toFixed(3).padStart(6, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/** AV-1304. A gap to the best lap with its sign said, to the hundredth: "+0.42", "−0.42" (a true minus), "0.00". */
export function formatLapDelta(seconds: number | undefined): string {
  if (!Number.isFinite(seconds)) return MISSING;
  const rounded = Math.round((seconds as number) * 100) / 100;
  return `${rounded > 0 ? '+' : rounded < 0 ? '\u2212' : ''}${Math.abs(rounded).toFixed(2)}`;
}

export function formatFileSize(bytes: number | undefined): string {
  if (!Number.isFinite(bytes)) return MISSING;
  const value = bytes as number;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  // Videos are the one input that reaches gigabytes (AV-1002).
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** "+0.42 s" or "-0.42 s", the sign always said (AV-1303). */
export function formatGap(seconds: number): string {
  const rounded = Math.round(seconds * 100) / 100;
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : '±'}${Math.abs(rounded).toFixed(2)} s`;
}
