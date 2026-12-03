/**
 * Format-independent activity domain model (AV-101, TD-002).
 *
 * Every parser — GPX, FIT, TCX and KML — must produce this shape. UI, stats, map
 * and chart layers depend on this module only — never on parser output types.
 */

import type { PauseSettings } from './pause';

export type ActivitySourceFormat =
  | 'gpx'
  | 'fit'
  | 'tcx'
  | 'kml'
  | 'geojson'
  | 'csv'
  /** AV-1302 (TD-110). A Racelogic VBO file and an NMEA 0183 log. */
  | 'vbo'
  | 'nmea'
  /** AV-1306 (TD-114). A DriftBox `.brd` export. */
  | 'brd'
  /** An MP4/MOV that carries GoPro GPMF telemetry (`AV-902`). */
  | 'gopro'
  /** An MP4/MOV with no telemetry this app can use — a video, and only that. */
  | 'video'
  | 'unknown';

export type ActivitySport =
  | 'running'
  | 'cycling'
  | 'hiking'
  | 'walking'
  | 'swimming'
  | 'skiing'
  | 'rowing'
  /** AV-1301 (TD-109). Racing and driving on a track or road, by car or motorcycle. */
  | 'motorsport'
  | 'other'
  | 'unknown';

/** AV-1301 (TD-109). How each sport is named where a reader chooses one; `unknown` is a file that did not say. */
export const ACTIVITY_SPORT_LABELS: Record<ActivitySport, string> = {
  running: 'Running',
  cycling: 'Cycling',
  hiking: 'Hiking',
  walking: 'Walking',
  swimming: 'Swimming',
  skiing: 'Skiing',
  rowing: 'Rowing',
  motorsport: 'Motorsport',
  other: 'Other',
  unknown: 'Not stated',
};

export interface ActivitySource {
  format: ActivitySourceFormat;
  fileName?: string;
  fileSizeBytes?: number;
  parserVersion: string;
}

/**
 * Optional device metadata. `serialNumber` is modelled so a parser can capture
 * what a file contains, but it is a stable identifier: the UI never renders it
 * (plan §5, AV-405).
 */
export interface ActivityDeviceInfo {
  name?: string;
  manufacturer?: string;
  model?: string;
  product?: string;
  softwareVersion?: string;
  firmwareVersion?: string;
  serialNumber?: string;
  source?:
    | 'gpx_creator'
    | 'gpx_extension'
    | 'fit_device_info'
    | 'fit_file_id'
    | 'tcx_creator'
    | 'gopro_device'
    | 'unknown';
}

/** Fields safe to show. Deliberately excludes every stable identifier. */
export const DISPLAYABLE_DEVICE_FIELDS = [
  'manufacturer',
  'model',
  'product',
  'name',
  'softwareVersion',
  'firmwareVersion',
] as const satisfies readonly (keyof ActivityDeviceInfo)[];

/** True when there is at least one user-friendly field worth showing. */
export function hasDisplayableDevice(
  device: ActivityDeviceInfo | undefined,
): device is ActivityDeviceInfo {
  return Boolean(device) && DISPLAYABLE_DEVICE_FIELDS.some((field) => Boolean(device?.[field]));
}

export interface ActivityMetadata {
  name?: string;
  /**
   * AV-1010. Minutes east of UTC that the file states it was recorded in (a
   * FIT local time, an ISO time with an offset). Absent when the file does not
   * say, which is common: GPX and TCX times are usually written in UTC.
   */
  utcOffsetMinutes?: number;
  description?: string;
  sport?: ActivitySport;
  startTime?: Date;
  endTime?: Date;
  creator?: string;
  deviceName?: string;
  device?: ActivityDeviceInfo;
}

export interface ActivityPoint {
  index: number;
  time?: Date;
  lat?: number;
  lon?: number;
  elevationMeters?: number;
  distanceMeters?: number;
  heartRateBpm?: number;
  /**
   * AV-515. Foot cadence in **strides per minute** — one foot, the unit foot
   * pods and watches report. Named for running because that is the only sport
   * that charts it, but a walk or hike records the same measurement. Kept
   * separate from cycling cadence because
   * the two are different measurements that happen to share a name, and one
   * generic "rpm" field made the chart label a guess.
   */
  runningCadenceSpm?: number;
  /** Cycling cadence in revolutions per minute (pedal revolutions). */
  cyclingCadenceRpm?: number;
  powerWatts?: number;
  temperatureCelsius?: number;
  speedMetersPerSecond?: number;
  gradePercent?: number;
  /**
   * AV-1301 (TD-109). What a motorsport logger records, as fields of the activity (TD-002), in the
   * units named. Gear is an integer, 0 neutral and -1 reverse. Steering and the two G values are
   * signed, positive to the right (and, for longitudinal G, forwards).
   */
  engineRpm?: number;
  gear?: number;
  throttlePercent?: number;
  /** Brake line pressure in bar; `brakeOn` is the pedal switch, a separate reading. */
  brakeBar?: number;
  brakeOn?: boolean;
  steeringDegrees?: number;
  lateralG?: number;
  longitudinalG?: number;
  accuracyMeters?: number;
  /**
   * Which recorded segment this point belongs to. GPX files split a track into
   * <trkseg> elements — and may hold several <trk> elements — precisely because
   * the recording was interrupted. Points either side of a boundary are not
   * continuous, so distance must not be accumulated across one and no line
   * should be drawn between them.
   */
  segmentIndex?: number;
  extensions?: Record<string, unknown>;
}

export interface ActivityLap {
  index: number;
  /** AV-1306 (TD-114). A logger's lap that ended with the log, not at a line: listed, never the best lap. */
  partial?: boolean;
  startTime?: Date;
  endTime?: Date;
  distanceMeters?: number;
  durationSeconds?: number;
  /**
   * Energy the device estimated for this lap. Stated per lap because that is
   * how TCX states it, and it is an estimate from a model the file does not
   * describe — so it is reported where the file put it rather than summed into
   * an activity total this app would appear to vouch for.
   */
  caloriesKcal?: number;
}

export interface ActivityEvent {
  type: 'start' | 'stop' | 'pause' | 'resume' | 'lap' | 'marker' | 'unknown';
  time?: Date;
  pointIndex?: number;
  label?: string;
}

export interface ActivityStreams {
  hasLocation: boolean;
  hasElevation: boolean;
  hasTime: boolean;
  hasDistance: boolean;
  hasHeartRate: boolean;
  hasRunningCadence: boolean;
  hasCyclingCadence: boolean;
  hasSpeed: boolean;
  hasPower: boolean;
  hasTemperature: boolean;
  /** AV-1301 (TD-109). Each motorsport channel, set as the others are. */
  hasEngineRpm: boolean;
  hasGear: boolean;
  hasThrottle: boolean;
  hasBrakePressure: boolean;
  hasBrakeSwitch: boolean;
  hasSteering: boolean;
  hasLateralG: boolean;
  hasLongitudinalG: boolean;
}

/**
 * `AV-905`. A measurement that has no field of its own on `ActivityPoint`.
 *
 * `ActivityPoint` names the quantities an *activity* is made of — position,
 * elevation, heart rate, cadence. A camera also records things that are about
 * the camera rather than the athlete: how hard it was shaken, how fast it was
 * turning, how warm its own sensor board was. Those deserve to be seen, but
 * they do not deserve a field each on the type every parser has to satisfy, so
 * they arrive as named streams instead.
 *
 * **Aligned to points, not to their own clock.** A GoPro writes acceleration
 * at roughly 200 Hz and positions at 18 Hz. `valuesByPoint` holds one value per
 * `activity.points` entry, reduced over the interval that point covers, so a
 * stream plots on the same x-axis as every other chart and a hover on the map
 * still lands on a point. The alternative — a second timeline with its own
 * charts — would need a source-specific branch through the whole viewer, which
 * `TD-002` exists to prevent.
 */
export type SensorStreamDisplay = 'chart' | 'hidden';

export interface ActivitySensorStream {
  /** Stable identifier from the source; a GPMF four-character code today. */
  key: string;
  label: string;
  unit?: string;
  /**
   * Whether the viewer charts this stream. `hidden` streams are *declared* —
   * the reader is told the video contains them — but carry no values: a
   * per-frame quaternion is megabytes of data with nothing to say on a chart.
   */
  display: SensorStreamDisplay;
  /** A caveat without which the numbers would be read wrongly. */
  note?: string;
  /**
   * Sample rate in the source, where the samples establish one. Absent for a
   * stream that was declared without being read.
   */
  sampleRateHz?: number;
  /**
   * How many samples the source carried, before alignment. Absent for the same
   * reason: counting them would mean parsing them.
   */
  sourceSampleCount?: number;
  /**
   * One entry per `activity.points` index, `undefined` where the stream has
   * nothing covering that point. Present only when `display` is `chart`.
   */
  valuesByPoint?: (number | undefined)[];
}

export interface ActivityDerivedStats {
  pointCount: number;
  startTime?: Date;
  endTime?: Date;
  durationSeconds?: number;
  movingDurationSeconds?: number;
  distanceMeters?: number;
  /** Distance over elapsed duration, matching the `Duration` figure shown. */
  averageSpeedMetersPerSecond?: number;
  /** The same average expressed as pace, which is how runners read it. */
  averagePaceSecondsPerKm?: number;
  /**
   * TD-058. Distance over *moving* time: what a watch or a training log shows
   * as the average, and what the overview leads with. Absent when no moving
   * time could be worked out.
   */
  averageMovingSpeedMetersPerSecond?: number;
  averageMovingPaceSecondsPerKm?: number;
  elevationGainMeters?: number;
  elevationLossMeters?: number;
  minElevationMeters?: number;
  maxElevationMeters?: number;
  averageHeartRateBpm?: number;
  maxHeartRateBpm?: number;
  averagePowerWatts?: number;
  maxPowerWatts?: number;
}

/**
 * User-selectable chart x-axis. Point index is deliberately not a member: it is
 * an internal rendering fallback for activities that have neither distance nor
 * timestamps, never something the user picks.
 */
export type ChartXAxisMode = 'distance' | 'time';

/**
 * A contiguous span of `activity.points`, inclusive at both ends. Ranges are
 * expressed in point indices rather than axis units so a selection means the
 * same thing whichever x-axis the charts are showing (AV-509).
 */
export interface ActivityPointRange {
  startIndex: number;
  endIndex: number;
}

export type ActivityWarningSeverity = 'info' | 'warning' | 'error';

export interface ActivityWarning {
  code: string;
  message: string;
  severity: ActivityWarningSeverity;
  pointIndex?: number;
}

/**
 * AV-1024 (TD-093). What a cleaned view of an activity says about itself: the
 * pause setting its stats and the overlay's stops were worked out with, how it
 * was smoothed, and what was dropped. Absent on an activity as read from a file.
 */
export interface ActivityCleanup {
  pause: PauseSettings;
  smoothing: { method: 'none' | 'movingAverage' | 'kalman'; strength: number };
  dropped: { speed: number; elevation: number; total: number };
}

export interface Activity {
  id: string;
  source: ActivitySource;
  metadata: ActivityMetadata;
  points: ActivityPoint[];
  laps?: ActivityLap[];
  events?: ActivityEvent[];
  streams: ActivityStreams;
  /** AV-905. Named measurements with no `ActivityPoint` field of their own. */
  sensorStreams?: ActivitySensorStream[];
  derived?: ActivityDerivedStats;
  warnings: ActivityWarning[];
  /** AV-1024. Set only on the cleaned view of an activity; the file's own never has it. */
  cleanup?: ActivityCleanup;
}

/**
 * Speeds above this are not plausible on a bicycle, which is the fastest thing
 * this viewer plots. Generous enough for a fast descent (AV-513).
 */
export const MAX_PLAUSIBLE_CYCLING_SPEED_MPS = 35;
/** AV-1301 (TD-109). A racing car or motorcycle is faster than any rider: 140 m/s is 504 km/h. */
export const MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS = 140;

/** Running ceiling in metres per second; cycling's is `MAX_PLAUSIBLE_CYCLING_SPEED_MPS`, which every other sport uses. */
export const MAX_PLAUSIBLE_RUNNING_SPEED_MPS = 12;

/**
 * AV-1301. The ceiling readers keep recorded speeds under is the motorsport one, because a file's sport is
 * not always known when it is read; the consumers (`deriveSpeed`, the clean-up, derived G) apply this one,
 * for the sport the activity has now.
 */
export function speedLimitMps(sport: ActivitySport | undefined): number {
  return sport === 'motorsport' ? MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS : MAX_PLAUSIBLE_CYCLING_SPEED_MPS;
}

export function speedCeilingMps(sport: ActivitySport | undefined): number {
  if (sport === 'motorsport') return MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS;
  return sport === 'running' ? MAX_PLAUSIBLE_RUNNING_SPEED_MPS : MAX_PLAUSIBLE_CYCLING_SPEED_MPS;
}

/**
 * True when a recorded speed can be believed. A device that reports a negative
 * or absurd value has faulted, and the honest thing to do with a faulty reading
 * is to treat it as absent — a speed derived from positions is then used
 * instead, rather than drawing a spike the ride never contained.
 *
 * Recorded speed is checked against the *cycling* ceiling wherever it appears,
 * because a file's sport is not always known at the point the value is read.
 */
export function isPlausibleSpeed(
  value: number | undefined,
  ceiling: number = MAX_PLAUSIBLE_CYCLING_SPEED_MPS,
): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= ceiling;
}

/** A WGS84 position this app is willing to treat as a place. */
export interface Coordinate {
  lat: number;
  lon: number;
}

/**
 * Returns the pair when it is a usable WGS84 coordinate, and `undefined`
 * otherwise.
 *
 * The single definition of what this app treats as a place. Parsers use it to
 * decide what enters the model, and the map, stats and exporters use it through
 * `hasValidLocation` to decide what leaves — so a coordinate the app refuses to
 * draw is never one it stored, and never one it writes out.
 *
 * It returns the pair rather than a type predicate because it validates *two*
 * values: a predicate can narrow only its first argument, which would leave
 * every caller casting the longitude it had just been told was fine.
 */
export function toValidCoordinate(lat: unknown, lon: unknown): Coordinate | undefined {
  const usable =
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    // (0, 0) is Null Island: almost always a parser/device artefact, not a route.
    !(lat === 0 && lon === 0);

  return usable ? { lat, lon } : undefined;
}

/** True when the point carries a finite, in-range WGS84 coordinate pair. */
/**
 * AV-1302 (TD-110). Whether the activity's times count from its own start rather than a stated date:
 * a log with no date is read as if it began at the epoch. Its clock means nothing on the wall, so it
 * is never lined up against a video's clock nor written as a time of day.
 */
export const hasRelativeTime = (activity: Pick<Activity, 'warnings'>): boolean =>
  activity.warnings.some((warning) => warning.code === 'log_time_relative');

export function hasValidLocation(
  point: ActivityPoint,
): point is ActivityPoint & { lat: number; lon: number } {
  return toValidCoordinate(point.lat, point.lon) !== undefined;
}

/** Derives the stream availability flags from the points themselves. */
export function computeStreams(points: ActivityPoint[]): ActivityStreams {
  const streams: ActivityStreams = {
    hasLocation: false,
    hasElevation: false,
    hasTime: false,
    hasDistance: false,
    hasHeartRate: false,
    hasRunningCadence: false,
    hasCyclingCadence: false,
    hasSpeed: false,
    hasPower: false,
    hasTemperature: false,
    hasEngineRpm: false,
    hasGear: false,
    hasThrottle: false,
    hasBrakePressure: false,
    hasBrakeSwitch: false,
    hasSteering: false,
    hasLateralG: false,
    hasLongitudinalG: false,
  };

  for (const point of points) {
    if (hasValidLocation(point)) streams.hasLocation = true;
    if (Number.isFinite(point.elevationMeters)) streams.hasElevation = true;
    if (point.time instanceof Date && !Number.isNaN(point.time.getTime())) streams.hasTime = true;
    if (Number.isFinite(point.distanceMeters)) streams.hasDistance = true;
    if (Number.isFinite(point.heartRateBpm)) streams.hasHeartRate = true;
    if (Number.isFinite(point.runningCadenceSpm)) streams.hasRunningCadence = true;
    if (Number.isFinite(point.cyclingCadenceRpm)) streams.hasCyclingCadence = true;
    if (isPlausibleSpeed(point.speedMetersPerSecond, MAX_PLAUSIBLE_MOTORSPORT_SPEED_MPS)) streams.hasSpeed = true;
    if (Number.isFinite(point.powerWatts)) streams.hasPower = true;
    if (Number.isFinite(point.temperatureCelsius)) streams.hasTemperature = true;
    if (Number.isFinite(point.engineRpm)) streams.hasEngineRpm = true;
    if (Number.isFinite(point.gear)) streams.hasGear = true;
    if (Number.isFinite(point.throttlePercent)) streams.hasThrottle = true;
    if (Number.isFinite(point.brakeBar)) streams.hasBrakePressure = true;
    if (typeof point.brakeOn === 'boolean') streams.hasBrakeSwitch = true;
    if (Number.isFinite(point.steeringDegrees)) streams.hasSteering = true;
    if (Number.isFinite(point.lateralG)) streams.hasLateralG = true;
    if (Number.isFinite(point.longitudinalG)) streams.hasLongitudinalG = true;
  }

  return streams;
}
