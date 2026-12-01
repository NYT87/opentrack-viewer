import type { Activity, ChartXAxisMode } from './activity';
import {
  isAmbiguousSport,
  resolvePerformanceMetric,
  type PerformanceMetric,
} from './performance';
import { deriveGForces, getXAxisAvailability } from './series';

/** Every metric the chart panel knows how to plot. */
export type ActivityChartKind =
  | 'elevation'
  | 'pace'
  | 'speed'
  | 'cadence'
  | 'cyclingCadence'
  | 'heartRate'
  | 'power'
  | 'temperature'
  // AV-1301 (TD-109).
  | 'engineRpm'
  | 'gear'
  | 'throttle'
  | 'brakePressure'
  | 'brakeSwitch'
  | 'steering'
  | 'lateralG'
  | 'longitudinalG';

export interface ActivityChartDefinition {
  kind: ActivityChartKind;
  label: string;
  available: boolean;
  unavailableReason?: string;
  defaultXAxisMode: ChartXAxisMode;
  supportedXAxisModes: ChartXAxisMode[];
}

/**
 * §18 guardrail: one chart panel, elevation first, then run pace/cadence when
 * the data supports them.
 *
 * AV-704: heart rate, power and temperature joined the list with FIT support.
 * Nothing about their availability rules changed to allow it — they were always
 * modelled here, and a GPX file with the same extensions gets the same charts.
 * Order runs from the shape of the route to the body to the environment.
 */
export const VISIBLE_CHART_KINDS: ActivityChartKind[] = [
  'elevation',
  'pace',
  'speed',
  'cadence',
  'cyclingCadence',
  'heartRate',
  'power',
  'temperature',
  // AV-1301 (TD-109). The car's channels, after the body's and the environment's.
  'engineRpm',
  'gear',
  'throttle',
  'brakePressure',
  'brakeSwitch',
  'steering',
  'lateralG',
  'longitudinalG',
];

const LABELS: Record<ActivityChartKind, string> = {
  elevation: 'Elevation',
  pace: 'Pace',
  speed: 'Speed',
  cadence: 'Cadence',
  // Named apart from running cadence, because a ride shows both entries: the
  // running one explaining why it is empty, this one carrying the data. Two
  // charts called "Cadence" would be a puzzle rather than a pair.
  cyclingCadence: 'Pedal cadence',
  heartRate: 'Heart rate',
  power: 'Power',
  temperature: 'Temperature',
  engineRpm: 'Engine RPM',
  gear: 'Gear',
  throttle: 'Throttle',
  brakePressure: 'Brake pressure',
  brakeSwitch: 'Brake switch',
  steering: 'Steering',
  lateralG: 'Lateral G',
  longitudinalG: 'Longitudinal G',
};

/** AV-1301. What a derived G is called wherever it is shown, so it is never taken for measured. */
export const DERIVED_SUFFIX = ' (derived)';

/** The note under a derived G chart: where the numbers come from and how far to trust them. */
export const DERIVED_G_NOTE =
  'Derived from GPS speed and heading, averaged over one second and held to 5 g. It follows the ' +
  'line the GPS drew, so it is smoother and lower than a sensor in the car would read.';

function isRunning(activity: Activity): boolean {
  return activity.metadata.sport === 'running';
}

function isMotorsport(activity: Activity): boolean {
  return activity.metadata.sport === 'motorsport';
}

function isCycling(activity: Activity): boolean {
  return activity.metadata.sport === 'cycling';
}

/**
 * AV-507. The single place that decides which charts an activity can show.
 * Every rule reads the normalized activity — never the source file format — so
 * a FIT run and a GPX run get the same answer.
 */
export function getChartAvailability(
  activity: Activity,
  /**
   * AV-908. The metric **already resolved**, not a raw preference.
   *
   * Resolved by the caller and passed in, because availability is often asked
   * about a focused slice while the choice belongs to the whole activity: a
   * selection too short to have a pace cannot answer "pace or speed", and
   * re-resolving against it would silently swap the chart under a switch still
   * pressed on the other one.
   */
  metric: PerformanceMetric = resolvePerformanceMetric(activity),
): ActivityChartDefinition[] {
  const axes = getXAxisAvailability(activity);
  const supportedXAxisModes = axes.filter((axis) => axis.available).map((axis) => axis.mode);
  const hasDistance = supportedXAxisModes.includes('distance');
  const hasTime = supportedXAxisModes.includes('time');
  const defaultXAxisMode: ChartXAxisMode = hasDistance ? 'distance' : 'time';
  const running = isRunning(activity);
  const cycling = isCycling(activity);
  const motorsport = isMotorsport(activity);

  /*
   * AV-908. A file that never said what it was gets whichever of the two the
   * reader asked for. A file that did say keeps exactly what it always showed:
   * this adds a choice where there was none, rather than re-opening settled
   * ones. A camera is the case in point — it records a moving track and cannot
   * know whether it was running, riding or driving.
   */
  const ambiguous = isAmbiguousSport(activity);
  const otherMetric = (kind: 'pace' | 'speed') =>
    `Showing ${kind === 'pace' ? 'speed' : 'pace'} for this activity. ` +
    `Switch to ${kind} to chart it.`;

  const define = (
    kind: ActivityChartKind,
    available: boolean,
    unavailableReason?: string,
  ): ActivityChartDefinition => ({
    kind,
    label: LABELS[kind],
    available,
    ...(available ? {} : { unavailableReason }),
    defaultXAxisMode,
    supportedXAxisModes,
  });

  const { streams } = activity;

  /*
   * AV-1301 (TD-109). Recorded G is charted as any channel is. Where none is recorded, a motorsport
   * activity charts G derived from its positions, labelled so; any other sport is told how to get it.
   */
  const gForceChart = (
    kind: 'lateralG' | 'longitudinalG',
    recorded: boolean,
    values: (number | undefined)[],
  ): ActivityChartDefinition => {
    if (recorded) return define(kind, true);
    const derivable = values.some((value) => value !== undefined);
    const entry = define(
      kind,
      derivable,
      motorsport
        ? 'G is derived from GPS speed and heading, which needs positions and timestamps.'
        : `This activity has no ${LABELS[kind].toLowerCase()} data. Set the sport to Motorsport to derive it from GPS speed and heading.`,
    );
    return derivable ? { ...entry, label: `${entry.label}${DERIVED_SUFFIX}` } : entry;
  };

  return [
    define(
      'elevation',
      streams.hasElevation,
      'This activity has no elevation data.',
    ),
    define(
      'pace',
      (running || (ambiguous && metric === 'pace')) && hasDistance && hasTime,
      ambiguous
        ? metric === 'pace'
          ? 'Pace needs both distance and timestamps.'
          : otherMetric('pace')
        : running
          ? 'Pace needs both distance and timestamps.'
          : 'Pace is shown for running activities.',
    ),
    define(
      // AV-513: speed answers for cycling what pace answers for running.
      'speed',
      (cycling || motorsport || (ambiguous && metric === 'speed')) && (streams.hasSpeed || (hasDistance && hasTime)),
      ambiguous
        ? metric === 'speed'
          ? 'Speed needs recorded speed, or both distance and timestamps.'
          : otherMetric('speed')
        : cycling || motorsport
          ? 'Speed needs recorded speed, or both distance and timestamps.'
          : 'Speed is shown for cycling and motorsport activities.',
    ),
    define(
      'cadence',
      running && streams.hasRunningCadence,
      !running
        ? 'Cadence is shown for running activities.'
        : 'This activity has no cadence data.',
    ),
    define(
      // Pedal revolutions, for rides that record them.
      'cyclingCadence',
      cycling && streams.hasCyclingCadence,
      !cycling
        ? 'Pedal cadence is shown for cycling activities.'
        : 'This activity has no cadence data.',
    ),
    define('heartRate', streams.hasHeartRate, 'This activity has no heart rate data.'),
    define('power', streams.hasPower, 'This activity has no power data.'),
    define('temperature', streams.hasTemperature, 'This activity has no temperature data.'),
    define('engineRpm', streams.hasEngineRpm, 'This activity has no engine RPM data.'),
    define('gear', streams.hasGear, 'This activity has no gear data.'),
    define('throttle', streams.hasThrottle, 'This activity has no throttle data.'),
    define('brakePressure', streams.hasBrakePressure, 'This activity has no brake pressure data.'),
    define('brakeSwitch', streams.hasBrakeSwitch, 'This activity has no brake switch data.'),
    define('steering', streams.hasSteering, 'This activity has no steering data.'),
    gForceChart('lateralG', streams.hasLateralG, deriveGForces(activity).lateral),
    gForceChart('longitudinalG', streams.hasLongitudinalG, deriveGForces(activity).longitudinal),
  ];
}

/** The charts the panel should render, in display order. */
export function getVisibleCharts(
  activity: Activity,
  metric?: PerformanceMetric,
): ActivityChartDefinition[] {
  const availability = getChartAvailability(activity, metric);
  return VISIBLE_CHART_KINDS.map(
    (kind) => availability.find((entry) => entry.kind === kind)!,
  );
}

/**
 * AV-516. Whether the chart panel has anything to draw. Without one, the
 * viewer omits the whole charts section and its link, rather than leaving a
 * box of axis switches over nothing.
 */
export function hasAnyChart(activity: Activity, metric?: PerformanceMetric): boolean {
  return (
    getChartAvailability(activity, metric).some((chart) => chart.available) ||
    (activity.sensorStreams ?? []).some((stream) => stream.display === 'chart')
  );
}
