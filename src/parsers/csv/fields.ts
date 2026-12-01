import type { ActivitySport } from '../../domain/activity';
import { PSI_PER_BAR } from '../../domain/units';

/**
 * AV-1302 (TD-110). What a column of a CSV can be read as, and the units each offers. A unit is a factor
 * to the unit the activity stores (TD-109), so a conversion is one multiplication and the dialog, the
 * parser and the remembered mapping share one table.
 */
export type CsvField =
  | 'ignore'
  | 'timeAbsolute'
  | 'timeSeconds'
  | 'lat'
  | 'lon'
  | 'speed'
  | 'elevation'
  | 'distance'
  | 'heartRate'
  | 'rpm'
  | 'gear'
  | 'throttle'
  | 'brake'
  | 'brakeOn'
  | 'steering'
  | 'lateralG'
  | 'longitudinalG';

export interface FieldUnit {
  id: string;
  label: string;
  /** Multiply a value in this unit to get the stored one. */
  factor: number;
}

export interface FieldSpec {
  field: CsvField;
  label: string;
  units?: FieldUnit[];
}

const G = 9.80665;

export const FIELD_SPECS: FieldSpec[] = [
  { field: 'ignore', label: 'Ignore' },
  { field: 'timeAbsolute', label: 'Time — date-time' },
  {
    field: 'timeSeconds',
    label: 'Time — seconds from start',
    units: [
      { id: 's', label: 'seconds', factor: 1 },
      { id: 'ms', label: 'milliseconds', factor: 0.001 },
    ],
  },
  { field: 'lat', label: 'Latitude' },
  { field: 'lon', label: 'Longitude' },
  {
    field: 'speed',
    label: 'Speed',
    units: [
      { id: 'kmh', label: 'km/h', factor: 1 / 3.6 },
      { id: 'mph', label: 'mph', factor: 0.44704 },
      { id: 'ms', label: 'm/s', factor: 1 },
    ],
  },
  {
    field: 'elevation',
    label: 'Elevation',
    units: [
      { id: 'm', label: 'metres', factor: 1 },
      { id: 'ft', label: 'feet', factor: 0.3048 },
    ],
  },
  {
    field: 'distance',
    label: 'Distance',
    units: [
      { id: 'm', label: 'metres', factor: 1 },
      { id: 'km', label: 'kilometres', factor: 1000 },
      { id: 'mi', label: 'miles', factor: 1609.344 },
    ],
  },
  { field: 'heartRate', label: 'Heart rate' },
  { field: 'rpm', label: 'Engine RPM' },
  { field: 'gear', label: 'Gear' },
  {
    field: 'throttle',
    label: 'Throttle',
    units: [
      { id: 'percent', label: '%', factor: 1 },
      { id: 'fraction', label: '0 to 1', factor: 100 },
    ],
  },
  {
    field: 'brake',
    label: 'Brake pressure',
    units: [
      { id: 'bar', label: 'bar', factor: 1 },
      { id: 'psi', label: 'psi', factor: 1 / PSI_PER_BAR },
    ],
  },
  { field: 'brakeOn', label: 'Brake switch (on or off)' },
  {
    field: 'steering',
    label: 'Steering angle',
    units: [
      { id: 'deg', label: 'degrees', factor: 1 },
      { id: 'rad', label: 'radians', factor: 180 / Math.PI },
    ],
  },
  {
    field: 'lateralG',
    label: 'Lateral G',
    units: [
      { id: 'g', label: 'g', factor: 1 },
      { id: 'ms2', label: 'm/s²', factor: 1 / G },
    ],
  },
  {
    field: 'longitudinalG',
    label: 'Longitudinal G',
    units: [
      { id: 'g', label: 'g', factor: 1 },
      { id: 'ms2', label: 'm/s²', factor: 1 / G },
    ],
  },
];

export const FIELD_SPEC = new Map(FIELD_SPECS.map((spec) => [spec.field, spec]));

/** The factor for a field's unit; the first unit when the id is missing or stale. */
export function unitFactor(field: CsvField, unit: string | undefined): number {
  const units = FIELD_SPEC.get(field)?.units;
  return (units?.find((entry) => entry.id === unit) ?? units?.[0])?.factor ?? 1;
}

export interface ColumnChoice {
  field: CsvField;
  /** The unit's id; absent where the field has no choice. */
  unit?: string;
}

export interface ColumnMapping {
  delimiter: string;
  decimal: '.' | ',';
  sport: ActivitySport;
  /** By column index. */
  columns: ColumnChoice[];
}

export const DELIMITERS = [
  { value: ',', label: 'Comma' },
  { value: ';', label: 'Semicolon' },
  { value: '\t', label: 'Tab' },
];

/**
 * Header names that map without asking. Compared with case, spaces, punctuation and a trailing unit in
 * brackets or after a slash taken out, so `Speed (km/h)`, `speed_kmh` and `SPEED` meet.
 */
const ALIASES: [CsvField, string | undefined, string[]][] = [
  ['timeAbsolute', undefined, ['datetime', 'timestamp', 'utc', 'utctime', 'gpstime', 'datetimeutc']],
  ['timeSeconds', 's', ['time', 'times', 'timeseconds', 'elapsed', 'elapsedtime', 'seconds', 'sessiontime', 'timestamps']],
  ['lat', undefined, ['lat', 'latitude', 'gpslat', 'gpslatitude']],
  ['lon', undefined, ['lon', 'lng', 'long', 'longitude', 'gpslon', 'gpslong', 'gpslongitude']],
  ['speed', undefined, ['speed', 'velocity', 'gpsspeed', 'groundspeed', 'vehiclespeed']],
  ['elevation', undefined, ['elevation', 'altitude', 'alt', 'height', 'gpsalt', 'gpsaltitude']],
  ['distance', undefined, ['distance', 'dist', 'odometer']],
  ['heartRate', undefined, ['hr', 'heartrate', 'pulse']],
  ['rpm', undefined, ['rpm', 'enginerpm', 'enginespeed', 'revs']],
  ['gear', undefined, ['gear', 'gearposition']],
  ['throttle', undefined, ['throttle', 'throttlepos', 'throttleposition', 'tps', 'accelpedal', 'accelerator']],
  ['brake', undefined, ['brake', 'brakepressure', 'brakepress', 'brakebar']],
  ['brakeOn', undefined, ['brakeswitch', 'brakeon', 'brakepedal']],
  ['steering', undefined, ['steer', 'steering', 'steeringangle', 'steerangle', 'steeringwheel']],
  ['lateralG', undefined, ['latacc', 'latg', 'lateralg', 'lateralacc', 'lateralacceleration', 'gy', 'accely']],
  ['longitudinalG', undefined, ['longacc', 'longg', 'longitudinalg', 'longitudinalacc', 'longitudinalacceleration', 'gx', 'accelx']],
];

/** What a header says, reduced to its name and the unit it states. */
export function normalizeHeader(name: string): { key: string; unit: string } {
  // A header is a name: a hostile one is cut short before the patterns below see it.
  const lower = name.slice(0, 200).toLowerCase().trim();
  const bracket = /[([]\s*([^)\]]*)[)\]]/.exec(lower)?.[1]?.trim() ?? '';
  let key = lower.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/[^a-z0-9]/g, '');
  let unit = bracket;
  const suffix = /(kmh|mph|psi|bar)$/.exec(key)?.[1];
  if (suffix && key.length > suffix.length) {
    unit ||= suffix;
    key = key.slice(0, -suffix.length);
  }
  return { key, unit };
}

const UNIT_IDS: Record<string, string> = {
  'km/h': 'kmh', kmh: 'kmh', kph: 'kmh', mph: 'mph', 'm/s': 'ms', ms: 'ms', ft: 'ft', feet: 'ft', m: 'm',
  km: 'km', mi: 'mi', psi: 'psi', bar: 'bar', deg: 'deg', '°': 'deg', degrees: 'deg', rad: 'rad',
  g: 'g', 'm/s²': 'ms2', 'm/s2': 'ms2', ms2: 'ms2', '%': 'percent', percent: 'percent', s: 's', sec: 's',
};

/** The mapping a header name suggests, or ignore. */
export function suggestColumn(name: string): ColumnChoice {
  const { key, unit } = normalizeHeader(name);
  for (const [field, defaultUnit, names] of ALIASES) {
    if (!names.includes(key)) continue;
    const spec = FIELD_SPEC.get(field);
    if (!spec?.units) return { field };
    const stated = UNIT_IDS[unit];
    const unitId = spec.units.some((entry) => entry.id === stated) ? stated : (defaultUnit ?? spec.units[0]!.id);
    return { field, unit: unitId };
  }
  return { field: 'ignore' };
}

/** Each field may be read from one column; a second claimant is left to the reader, so it starts ignored. */
export function suggestColumns(header: string[]): ColumnChoice[] {
  const taken = new Set<CsvField>();
  return header.map((name) => {
    const choice = suggestColumn(name);
    if (choice.field === 'ignore' || taken.has(choice.field)) return { field: 'ignore' };
    taken.add(choice.field);
    return choice;
  });
}

/** Whether the mapping gives the activity something to stand on: a time or a position. */
export function mappingIsUsable(columns: ColumnChoice[]): boolean {
  const fields = new Set(columns.map((column) => column.field));
  return (
    fields.has('timeAbsolute') ||
    fields.has('timeSeconds') ||
    (fields.has('lat') && fields.has('lon'))
  );
}

/** A motorsport channel mapped means the file is probably a racing log. */
export function suggestSport(columns: ColumnChoice[]): ActivitySport {
  const motorsport: CsvField[] = ['rpm', 'gear', 'throttle', 'brake', 'brakeOn', 'steering', 'lateralG', 'longitudinalG'];
  return columns.some((column) => motorsport.includes(column.field)) ? 'motorsport' : 'unknown';
}
