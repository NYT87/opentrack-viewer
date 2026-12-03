import { useMemo } from 'react';
import { nearestRow, type LapComparison } from '../domain/laps/compare';
import { ggEnvelope, ggPoints, ggRange, ggSummary, type GgPoint } from '../domain/laps/gg';
import { gPlotPoint, gRings } from '../overlay/motorsport';
import { speedUnitLabel, toDisplaySpeed, type UnitSystem } from '../domain/units';
import { useLapTimingStore } from '../state/lapTimingStore';
import { COMPARED_COLOR, REFERENCE_COLOR } from './lapComparisonColors';
import { PALETTE_GRADIENT, paletteColor, speedRange } from './trackColors';

/** The plot's radius in its own units, and the margin round it for the labels. */
const R = 100;
const PAD = 14;
/** The most points drawn; the summary reads them all. */
const MAX_DRAWN = 1500;

const g = (value: number) => `${value.toFixed(2)} g`;
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '-' : ''}${Math.abs(value).toFixed(2)} g`;

/**
 * AV-1402 (TD-120). The G-G diagram (friction circle): each row's lateral G across (positive right) and longitudinal
 * up (positive forwards), in the overlay G plot's geometry. While comparing, the compared lap's points are shaded
 * by speed over the reference lap's outline (its largest G in each direction); alone, the lap's own. The point at the
 * shared cursor is ringed, and the figures are written below, so the picture is never the only way to read it.
 */
export function GgDiagram({
  aligned,
  reference,
  compared,
  units,
}: {
  aligned: LapComparison;
  reference: string;
  /** The compared lap's name while two laps are compared. */
  compared?: string;
  units: UnitSystem;
}) {
  const cursor = useLapTimingStore((state) => state.cursorMeters);
  const side = compared ? 'compared' : 'reference';
  const shown = useMemo(() => ggPoints(aligned.rows, side), [aligned, side]);
  const referencePoints = useMemo(() => (compared ? ggPoints(aligned.rows, 'reference') : shown), [aligned, compared, shown]);
  const range = ggRange([...shown, ...referencePoints]);
  const rings = gRings(range);
  const outline = useMemo(() => (compared ? ggEnvelope(referencePoints) : []), [compared, referencePoints]);
  const speeds = useMemo(() => speedRange(shown.map((point) => point.speed)), [shown]);
  const drawn = useMemo(() => {
    const every = Math.max(1, Math.ceil(shown.length / MAX_DRAWN));
    return shown.filter((_, k) => k % every === 0);
  }, [shown]);
  const derived = aligned.derived.lateralG || aligned.derived.longitudinalG;

  const place = (point: Pick<GgPoint, 'lateral' | 'longitudinal'>) => {
    const { x, y } = gPlotPoint(point.lateral, point.longitudinal, range);
    return { cx: x * R, cy: -y * R };
  };
  const row = cursor === undefined ? undefined : nearestRow(aligned.rows, cursor);
  const atCursor = row && row[side].lateralG !== undefined && row[side].longitudinalG !== undefined ? { lateral: row[side].lateralG!, longitudinal: row[side].longitudinalG! } : undefined;
  const marker = atCursor ? place(atCursor) : undefined;

  const laps = [
    { name: reference, points: referencePoints },
    ...(compared ? [{ name: compared, points: shown }] : []),
  ];
  const lines = laps.map(({ name, points }) => {
    // A lap of the other file has no derived G (only this file's points get it): say so, not 0.00 g.
    if (points.length === 0) return `${name}: no G recorded.`;
    const { braking, acceleration, cornering } = ggSummary(points);
    return `${name}: braking ${g(braking)}, acceleration ${g(acceleration)}, cornering ${g(cornering)}.`;
  });
  const label = `G-G diagram${derived ? ' (derived)' : ''}: ${compared ? `${compared} as points${shown.length > 0 ? '' : ' (none: no G recorded)'}${referencePoints.length > 0 ? `, ${reference} as the outline` : ''}` : `${reference} as points`}, plotted to ${range} g from the centre. ${lines.join(' ')}`;

  return (
    <div className="gg" data-testid="gg-diagram">
      <h3 className="laps__title">G-G diagram{derived ? ' (derived)' : ''}</h3>
      <svg className="gg__svg" viewBox={`${-R - PAD} ${-R - PAD} ${2 * (R + PAD)} ${2 * (R + PAD)}`} role="img" aria-label={label} data-testid="gg-svg">
        {rings.map((ring) => (
          <circle key={ring} className="gg__ring" r={ring * R} />
        ))}
        <line className="gg__axis" x1={-R} x2={R} y1={0} y2={0} />
        <line className="gg__axis" x1={0} x2={0} y1={-R} y2={R} />
        <text className="gg__label" x={R + 2} y={-3} textAnchor="end">
          {range} g right
        </text>
        <text className="gg__label" x={4} y={-R + 8}>
          {range} g forwards
        </text>
        <text className="gg__label" x={4} y={R - 2}>
          braking
        </text>
        <text className="gg__label" x={-R + 2} y={-3}>
          left
        </text>
        {outline.length > 1 && (
          <polygon
            className="gg__outline"
            data-testid="gg-outline"
            points={outline.map((point) => {
              const { cx, cy } = place(point);
              return `${cx.toFixed(1)},${cy.toFixed(1)}`;
            }).join(' ')}
            style={{ stroke: REFERENCE_COLOR }}
          />
        )}
        {drawn.map((point) => {
          const { cx, cy } = place(point);
          const fill = point.speed !== undefined && speeds ? paletteColor(point.speed, speeds.min, speeds.max) : compared ? COMPARED_COLOR : REFERENCE_COLOR;
          return <circle key={point.meters} className="gg__point" cx={cx} cy={cy} r={1.8} style={{ fill }} />;
        })}
        {marker && <circle className="gg__cursor" data-testid="gg-cursor" cx={marker.cx} cy={marker.cy} r={4.5} />}
      </svg>
      {speeds && (
        <div className="track-legend gg__legend">
          <span className="track-legend__bar" style={{ background: PALETTE_GRADIENT }} aria-hidden="true" />
          <span>
            Points shaded by speed, from {toDisplaySpeed(speeds.min, units).toFixed(0)} {speedUnitLabel(units)} (blue, slow) to {toDisplaySpeed(speeds.top, units).toFixed(0)}{' '}
            {speedUnitLabel(units)} (red, fast).
          </span>
        </div>
      )}
      <ul className="gg__summary" aria-label="Largest G of each lap shown">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {compared && <p className="laps__note">The outline is the reference lap's largest G in each direction.</p>}
      <p className="laps__note" data-testid="gg-cursor-note">
        {atCursor ? `At the cursor: lateral ${signed(atCursor.lateral)}, longitudinal ${signed(atCursor.longitudinal)}.` : 'Point at a chart to ring that moment on the diagram.'}
      </p>
    </div>
  );
}
