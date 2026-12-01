import { describe, expect, it } from 'vitest';
import {
  formatBrakePressure,
  formatBrakeSwitch,
  formatG,
  formatGear,
  formatRpm,
  formatSteering,
  formatThrottle,
} from './units';
import { ACTIVITY_SPORT_LABELS, computeStreams } from './activity';
import { getChartAvailability, getVisibleCharts } from './charts';
import { formatSeriesValue, yUnitLabel } from '../components/chartFormat';
import { buildSeries } from './series';
import { makeActivity } from '../test/helpers/activity';

const T0 = Date.UTC(2024, 0, 1, 10);
const at = (s: number) => new Date(T0 + s * 1000);

describe('motorsport formatting (AV-1301, TD-109)', () => {
  it('writes the gear as R, N, 1, 2...', () => {
    expect([-1, 0, 1, 6].map(formatGear)).toEqual(['R', 'N', '1', '6']);
    expect(formatGear(undefined)).toBe('—');
  });

  it('writes RPM and throttle whole, the switch as On and Off', () => {
    expect(formatRpm(7249.6)).toBe('7250 rpm');
    expect(formatThrottle(61.6)).toBe('62%');
    expect(formatBrakeSwitch(true)).toBe('On');
    expect(formatBrakeSwitch(false)).toBe('Off');
  });

  it('writes brake pressure in bar or psi by the unit system', () => {
    expect(formatBrakePressure(12.34)).toBe('12.3 bar');
    expect(formatBrakePressure(10, 'imperial')).toBe('145 psi');
  });

  it('writes steering with its side, positive to the right', () => {
    expect(formatSteering(12.4)).toBe('12° R');
    expect(formatSteering(-8)).toBe('8° L');
    expect(formatSteering(0.2)).toBe('0°');
  });

  it('writes G with one decimal and a sign', () => {
    expect(formatG(0.84)).toBe('+0.8 g');
    expect(formatG(-1.25)).toBe('-1.3 g');
    expect(formatG(-0.04)).toBe('0.0 g');
    expect(formatG(0)).toBe('0.0 g');
  });

  it('names every sport for the chooser, the unstated one "Not stated"', () => {
    expect(ACTIVITY_SPORT_LABELS.motorsport).toBe('Motorsport');
    expect(ACTIVITY_SPORT_LABELS.unknown).toBe('Not stated');
  });
});

describe('motorsport streams and charts (AV-1301)', () => {
  const channels = [
    { time: at(0), engineRpm: 3000, gear: 0, throttlePercent: 0, brakeBar: 5, brakeOn: false, steeringDegrees: -3, lateralG: 0.1, longitudinalG: -0.2 },
    { time: at(1), engineRpm: 4000, gear: 1, throttlePercent: 50, brakeBar: 0, brakeOn: true, steeringDegrees: 4, lateralG: 0.2, longitudinalG: 0.3 },
  ];

  it('sets each has-flag from the points', () => {
    const streams = computeStreams(makeActivity(channels).points);
    expect(streams).toMatchObject({ hasEngineRpm: true, hasGear: true, hasThrottle: true, hasBrakePressure: true, hasBrakeSwitch: true, hasSteering: true, hasLateralG: true, hasLongitudinalG: true });
    expect(computeStreams(makeActivity([{ time: at(0) }]).points)).toMatchObject({ hasEngineRpm: false, hasGear: false, hasBrakeSwitch: false, hasLateralG: false });
    // A switch that is off is still a reading.
    expect(computeStreams(makeActivity([{ brakeOn: false }]).points).hasBrakeSwitch).toBe(true);
  });

  it('charts each recorded channel and offers the absent ones disabled with the reason', () => {
    const kinds = ['engineRpm', 'gear', 'throttle', 'brakePressure', 'brakeSwitch', 'steering', 'lateralG', 'longitudinalG'];
    const available = getChartAvailability(makeActivity(channels));
    for (const kind of kinds) expect(available.find((entry) => entry.kind === kind), kind).toMatchObject({ available: true });

    const bare = getChartAvailability(makeActivity([{ time: at(0) }, { time: at(1) }]));
    expect(bare.find((entry) => entry.kind === 'engineRpm')).toMatchObject({ available: false, unavailableReason: 'This activity has no engine RPM data.' });
    expect(bare.find((entry) => entry.kind === 'brakeSwitch')).toMatchObject({ available: false, unavailableReason: expect.stringMatching(/brake switch/) });
    expect(getVisibleCharts(makeActivity(channels)).map((chart) => chart.kind)).toEqual(expect.arrayContaining(kinds));
  });

  it('offers derived G only for motorsport, labelled, and tells another sport how to get it', () => {
    const track = Array.from({ length: 12 }, (_, i) => ({
      time: at(i),
      lat: 40 + i * 0.0002,
      lon: -3 + 0.00002 * i * i,
      speedMetersPerSecond: 20,
    }));
    const ride = makeActivity(track);
    ride.metadata.sport = 'cycling';
    expect(getChartAvailability(ride).find((entry) => entry.kind === 'lateralG')).toMatchObject({
      available: false,
      unavailableReason: expect.stringMatching(/Set the sport to Motorsport/),
    });

    const drive = makeActivity(track);
    drive.metadata.sport = 'motorsport';
    const lateral = getChartAvailability(drive).find((entry) => entry.kind === 'lateralG')!;
    expect(lateral).toMatchObject({ available: true, label: 'Lateral G (derived)' });
    expect(buildSeries(drive, 'lateralG', 'time').label).toBe('Lateral G (derived)');
    // The speed chart is a motorsport chart too.
    expect(getChartAvailability(drive).find((entry) => entry.kind === 'speed')?.available).toBe(true);
  });

  it('keeps a recorded G undecorated, and says nothing derived for it', () => {
    const drive = makeActivity(channels);
    drive.metadata.sport = 'motorsport';
    expect(getChartAvailability(drive).find((entry) => entry.kind === 'lateralG')?.label).toBe('Lateral G');
  });

  it('formats a chart value for the reader: brake pressure in psi, gear as a letter', () => {
    const drive = makeActivity(channels);
    const brake = buildSeries(drive, 'brakePressure', 'time');
    expect(yUnitLabel(brake, 'imperial')).toBe('psi');
    expect(formatSeriesValue(10, brake, 'imperial')).toBe('145 psi');
    expect(formatSeriesValue(10, brake, 'metric')).toBe('10.0 bar');
    expect(formatSeriesValue(0, buildSeries(drive, 'gear', 'time'), 'metric')).toBe('N');
    expect(formatSeriesValue(1, buildSeries(drive, 'brakeSwitch', 'time'), 'metric')).toBe('On');
    expect(formatSeriesValue(-0.2, buildSeries(drive, 'longitudinalG', 'time'), 'metric')).toBe('-0.2 g');
  });
});
