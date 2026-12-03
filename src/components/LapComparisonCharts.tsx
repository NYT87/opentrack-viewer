import { useCallback, useMemo, useRef } from 'react';
import type { ComparisonRow, LapChannels, LapComparison } from '../domain/laps/compare';
import {
  brakePressureUnitLabel,
  formatDistance,
  formatGap,
  formatLapTime,
  formatThrottle,
  speedUnitLabel,
  toDisplayBrakePressure,
  toDisplaySpeed,
  type UnitSystem,
} from '../domain/units';
import { useLapTimingStore } from '../state/lapTimingStore';
import { useMeasuredWidth } from './ActivityChart';
import { COMPARED_COLOR, REFERENCE_COLOR } from './lapComparisonColors';

const CHART_HEIGHT = 150;
const PLOT = { left: 52, right: 14, top: 10, bottom: 24 };
/** Cap on the points drawn per line; the rows (up to 5000) still back the readout. */
const MAX_DRAWN = 900;
/** PageUp and PageDown move the cursor this share of the lap. */
const PAGE_SHARE = 0.1;

/**
 * AV-1401 (TD-115). What the charts need of the laps: the rows by distance and the lap's name, and the compared
 * lap's name when there is one. A comparison (`ActiveComparison`) is one; a lap alone (`LapProfile`) is one
 * without `compared`, and its charts draw the one line and no delta.
 */
export interface ChartedLaps {
  aligned: LapComparison;
  reference: { legend: string };
  compared?: { legend: string };
}

/** The legend: each lap's colour and its name in words (AV-1305). */
export function ComparisonLegend({ comparison }: { comparison: ChartedLaps }) {
  const entry = (role: string, color: string, text: string) => (
    <li>
      <span className="lap-compare__swatch" style={{ background: color }} aria-hidden="true" />
      {role}: {text}
    </li>
  );
  return (
    <ul className="lap-compare__legend" aria-label={comparison.compared ? 'Legend of the two laps' : 'Legend of the lap'}>
      {comparison.compared
        ? entry('Reference', REFERENCE_COLOR, comparison.reference.legend)
        : entry('Lap', REFERENCE_COLOR, comparison.reference.legend)}
      {comparison.compared && entry('Compared', COMPARED_COLOR, comparison.compared.legend)}
    </ul>
  );
}

interface ChartSpec {
  key: string;
  title: string;
  unit: string;
  /** Values of each lap at a row, in the unit shown. */
  read: (row: ComparisonRow) => { reference?: number; compared?: number };
  /** A value in the unit shown, with its unit. */
  format: (value: number) => string;
  /** What the cursor reads, where it is not each lap's value. */
  describe?: (row: ComparisonRow) => string;
  /** A level to mark (the delta's zero). */
  zero?: boolean;
  /** AV-1401. Keep zero in view without marking it (G: straight-line driving sits at nothing). */
  includeZero?: boolean;
}

const rowStep = (rows: ComparisonRow[]) => (rows.length > 1 ? rows[1]!.meters - rows[0]!.meters : 1) || 1;
// The last row is the shorter lap's exact end, which the step may not land on.
const rowAt = (rows: ComparisonRow[], meters: number) =>
  meters >= (rows.at(-1)?.meters ?? 0) ? rows.at(-1) : rows[Math.max(0, Math.round(meters / rowStep(rows)))];

const deltaWords = (seconds: number) => (seconds > 0 ? 'the compared lap is behind' : seconds < 0 ? 'the compared lap is ahead' : 'level');

function niceStep(span: number, target: number): number {
  const raw = span / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const base = raw / power;
  return (base >= 5 ? 5 : base >= 2 ? 2 : 1) * power;
}

function ComparisonChart({
  spec,
  comparison,
  units,
  stretch,
}: {
  spec: ChartSpec;
  comparison: ChartedLaps;
  units: UnitSystem;
  stretch?: [number, number];
}) {
  const single = !comparison.compared;
  const cursor = useLapTimingStore((state) => state.cursorMeters);
  const setCursor = useLapTimingStore((state) => state.setCursorMeters);
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const width = useMeasuredWidth(containerRef);
  const { rows: allRows } = comparison.aligned;
  const lapLength = allRows.at(-1)?.meters ?? 0;
  // AV-1402. A stretch of distance (a corner's) limits the rows and the x domain; an empty one is ignored.
  const from = stretch ? Math.max(0, stretch[0]) : 0;
  const length = stretch ? Math.min(lapLength, stretch[1]) : lapLength;
  const zoomed = stretch !== undefined && length > from;
  const lo = zoomed ? from : 0;
  const hi = zoomed ? length : lapLength;
  const rows = useMemo(() => (zoomed ? allRows.filter((row) => row.meters >= lo && row.meters <= hi) : allRows), [allRows, zoomed, lo, hi]);

  const drawn = useMemo(() => {
    const every = Math.max(1, Math.ceil(rows.length / MAX_DRAWN));
    return rows.filter((_, k) => k % every === 0 || k === rows.length - 1);
  }, [rows]);

  const extent = useMemo(() => {
    const values = drawn.flatMap((row) => Object.values(spec.read(row))).filter((v): v is number => v !== undefined);
    const withZero = spec.zero || spec.includeZero ? [0] : [];
    let min = Math.min(...values, ...withZero);
    let max = Math.max(...values, ...withZero);
    if (!(max > min)) {
      min -= 1;
      max += 1;
    }
    return { min, max };
  }, [drawn, spec]);

  const x = (meters: number) => PLOT.left + (hi > lo ? ((meters - lo) / (hi - lo)) * (width - PLOT.left - PLOT.right) : 0);
  const y = (value: number) => PLOT.top + (1 - (value - extent.min) / (extent.max - extent.min)) * (CHART_HEIGHT - PLOT.top - PLOT.bottom);
  const path = (which: 'reference' | 'compared') => {
    if (which === 'compared' && single) return '';
    // A lap with no reading for a stretch is drawn in separate runs, never joined across it.
    let d = '';
    let pen = false;
    for (const row of drawn) {
      const value = spec.read(row)[which];
      if (value === undefined) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${x(row.meters).toFixed(1)} ${y(value).toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  const step = rowStep(allRows);
  // A cursor outside the window is not on this stretch: no line, and the keys start from its edge.
  const active = cursor === undefined || cursor < lo - step / 2 || cursor > hi + step / 2 ? undefined : rowAt(allRows, Math.min(hi, Math.max(lo, cursor)));
  const metersAtClientX = useCallback(
    (clientX: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return undefined;
      const inner = rect.width - PLOT.left - PLOT.right;
      return Math.min(hi, Math.max(lo, lo + ((clientX - rect.left - PLOT.left) / inner) * (hi - lo)));
    },
    [lo, hi],
  );
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    const current = active?.meters;
    const page = Math.max(step, (hi - lo) * PAGE_SHARE);
    const moved = (to: number) => Math.min(hi, Math.max(lo, to));
    let next: number | undefined;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = current === undefined ? lo : moved(current + step);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        next = current === undefined ? hi : moved(current - step);
        break;
      case 'PageUp':
        next = moved((current ?? lo) + page);
        break;
      case 'PageDown':
        next = moved((current ?? hi) - page);
        break;
      case 'Home':
        next = lo;
        break;
      case 'End':
        next = hi;
        break;
      case 'Escape':
        event.preventDefault();
        setCursor(undefined);
        return;
      default:
        return;
    }
    event.preventDefault();
    setCursor(next);
  };

  const ticks = useMemo(() => {
    const every = niceStep(Math.max(hi - lo, 1), Math.max(2, Math.floor((width - PLOT.left - PLOT.right) / 90)));
    const first = Math.ceil(lo / every - 1e-9);
    return Array.from({ length: Math.max(0, Math.floor(hi / every + 1e-9) - first + 1) }, (_, k) => (first + k) * every);
  }, [lo, hi, width]);
  const levels = useMemo(() => {
    const every = niceStep(extent.max - extent.min, 3);
    const first = Math.ceil(extent.min / every);
    return Array.from({ length: Math.floor(extent.max / every) - first + 1 }, (_, k) => (first + k) * every);
  }, [extent]);

  const readout = active
    ? spec.describe
      ? `${formatDistance(active.meters, units)}: ${spec.describe(active)}`
      : `${formatDistance(active.meters, units)}: ${[
        ['reference', comparison.reference.legend] as const,
        ...(comparison.compared ? [['compared', comparison.compared.legend] as const] : []),
      ]
        .map(([which, name]) => {
          const value = spec.read(active)[which];
          return `${name} ${value === undefined ? 'no reading' : spec.format(value)}`;
        })
        .join(', ')}`
    : 'No point selected';

  return (
    <section className="chart" aria-label={single ? `${spec.title} chart along the lap` : `${spec.title} comparison chart`}>
      <header className="chart__header">
        <h4 className="chart__title">
          {spec.title} ({spec.unit})
        </h4>
      </header>
      <div className="chart__plot" ref={containerRef}>
        <svg
          ref={svgRef}
          className="chart__svg"
          width={width}
          height={CHART_HEIGHT}
          viewBox={`0 0 ${width} ${CHART_HEIGHT}`}
          role="slider"
          tabIndex={0}
          aria-label={single ? `${spec.title}, by distance along the lap` : `${spec.title}, the two laps by distance along the lap`}
          aria-orientation="horizontal"
          aria-valuemin={Math.round(lo)}
          aria-valuemax={Math.round(hi)}
          aria-valuenow={Math.round(active?.meters ?? lo)}
          aria-valuetext={readout}
          data-testid={`compare-${spec.key}-chart-svg`}
          onKeyDown={onKeyDown}
          onMouseMove={(event) => setCursor(metersAtClientX(event.clientX))}
          onMouseLeave={() => setCursor(undefined)}
        >
          {levels.map((level) => (
            <g key={level}>
              <line className="chart__grid" x1={PLOT.left} x2={width - PLOT.right} y1={y(level)} y2={y(level)} />
              <text className="chart__axis-label" x={PLOT.left - 6} y={y(level)} textAnchor="end" dominantBaseline="middle">
                {Math.abs(level) < 10 ? Number(level.toFixed(2)) : Math.round(level)}
              </text>
            </g>
          ))}
          {/* The reference lap is the zero line, in its colour. */}
          {spec.zero && <line data-testid="compare-zero-line" x1={PLOT.left} x2={width - PLOT.right} y1={y(0)} y2={y(0)} style={{ stroke: REFERENCE_COLOR, strokeWidth: 2, strokeDasharray: '5 3' }} />}
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="chart__tick" x1={x(tick)} x2={x(tick)} y1={CHART_HEIGHT - PLOT.bottom} y2={CHART_HEIGHT - PLOT.bottom + 4} />
              <text className="chart__axis-label" x={x(tick)} y={CHART_HEIGHT - PLOT.bottom + 17} textAnchor="middle">
                {formatDistance(tick, units)}
              </text>
            </g>
          ))}
          <path className="chart__line" d={path('reference')} style={{ stroke: REFERENCE_COLOR }} />
          {!single && <path className="chart__line" d={path('compared')} style={{ stroke: COMPARED_COLOR }} />}
          {active && (
            <g className="chart__cursor" data-testid="compare-cursor">
              <line x1={x(active.meters)} x2={x(active.meters)} y1={PLOT.top} y2={CHART_HEIGHT - PLOT.bottom} />
            </g>
          )}
        </svg>
      </div>
    </section>
  );
}

/**
 * AV-1305 (TD-113). The two laps against distance along the lap: speed, throttle and brake where either lap has
 * them, and the time delta (compared less reference: above the zero line is slower), in the map's two colours
 * with one cursor shared by every chart and the map's markers. Written for this, not bent from the activity
 * chart, whose series are one line over the activity's own points.
 *
 * AV-1401 (TD-115). Also RPM, gear and lateral and longitudinal G where recorded (G also where derived, said in
 * the title), and a lap alone (no `compared`): the one line in the reference colour, with no delta.
 *
 * AV-1402 (TD-120). `stretch`, metres along the lap from and to, shows only that stretch: the x axis, the rows
 * drawn, the value scales and the keys' range all follow it. The cursor keeps its distance along the whole lap.
 */
export function LapComparisonCharts({ comparison, units, stretch }: { comparison: ChartedLaps; units: UnitSystem; stretch?: [number, number] }) {
  const { aligned } = comparison;
  const channel = (pick: (channels: LapChannels) => number | undefined, convert: (value: number) => number = (v) => v) => (row: ComparisonRow) => {
    const a = pick(row.reference);
    const b = pick(row.compared);
    return { reference: a === undefined ? undefined : convert(a), compared: b === undefined ? undefined : convert(b) };
  };
  const brakeLabel = aligned.brakeUnit === 'bar' ? brakePressureUnitLabel(units) : '%';
  const specs: ChartSpec[] = [
    ...(aligned.has.speed
      ? [{ key: 'speed', title: 'Speed', unit: speedUnitLabel(units), read: channel((c) => c.speed, (v) => toDisplaySpeed(v, units)), format: (v: number) => `${v.toFixed(1)} ${speedUnitLabel(units)}` }]
      : []),
    ...(aligned.has.throttle ? [{ key: 'throttle', title: 'Throttle', unit: '%', read: channel((c) => c.throttle), format: formatThrottle }] : []),
    ...(aligned.has.brake
      ? [
          {
            key: 'brake',
            title: 'Brake',
            unit: brakeLabel,
            read: channel((c) => c.brake, (v) => (aligned.brakeUnit === 'bar' ? toDisplayBrakePressure(v, units) : v)),
            format: (v: number) => (aligned.brakeUnit === 'bar' ? `${units === 'imperial' ? Math.round(v) : v.toFixed(1)} ${brakeLabel}` : formatThrottle(v)),
          },
        ]
      : []),
    ...(aligned.has.rpm ? [{ key: 'rpm', title: 'RPM', unit: 'rpm', read: channel((c) => c.rpm), format: (v: number) => `${Math.round(v)} rpm` }] : []),
    ...(aligned.has.gear ? [{ key: 'gear', title: 'Gear', unit: 'gear', read: channel((c) => c.gear), format: (v: number) => `gear ${Math.round(v)}` }] : []),
    ...(aligned.has.lateralG
      ? [{ key: 'lateral-g', title: `Lateral G${aligned.derived.lateralG ? ' (derived)' : ''}`, unit: 'g', includeZero: true, read: channel((c) => c.lateralG), format: (v: number) => `${v.toFixed(2)} g` }]
      : []),
    ...(aligned.has.longitudinalG
      ? [{ key: 'longitudinal-g', title: `Longitudinal G${aligned.derived.longitudinalG ? ' (derived)' : ''}`, unit: 'g', includeZero: true, read: channel((c) => c.longitudinalG), format: (v: number) => `${v.toFixed(2)} g` }]
      : []),
    ...(comparison.compared
      ? [
          {
            key: 'delta',
            title: 'Time delta',
            unit: 's',
            zero: true,
            read: (row: ComparisonRow) => ({ compared: row.deltaSeconds }),
            format: formatGap,
            describe: (row: ComparisonRow) => `${formatGap(row.deltaSeconds)}, ${deltaWords(row.deltaSeconds)}`,
          },
        ]
      : []),
  ];
  const cursor = useLapTimingStore((state) => state.cursorMeters);
  const row = cursor === undefined ? undefined : rowAt(aligned.rows, cursor);
  return (
    <div className="lap-compare__charts" data-testid="lap-comparison-charts">
      <ComparisonLegend comparison={comparison} />
      <p className="laps__note" data-testid="compare-readout">
        {!row
          ? `Point at a chart, or press its arrow keys, to read ${comparison.compared ? 'both laps' : 'the lap'} at a distance.`
          : comparison.compared
            ? `${formatDistance(row.meters, units)} along the lap: ${comparison.reference.legend} ${formatLapTime(row.referenceSeconds)}, ${comparison.compared.legend} ${formatLapTime(row.comparedSeconds)}, ${formatGap(row.deltaSeconds)} (${deltaWords(row.deltaSeconds)}).`
            : `${formatDistance(row.meters, units)} along the lap: ${comparison.reference.legend} ${formatLapTime(row.referenceSeconds)}.`}
      </p>
      {specs.map((spec) => (
        <ComparisonChart key={spec.key} spec={spec} comparison={comparison} units={units} stretch={stretch} />
      ))}
    </div>
  );
}
