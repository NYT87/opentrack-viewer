import { useMemo, useState } from 'react';
import type { Activity } from '../domain/activity';
import { buildSeries } from '../domain/series';
import { formatDistance, formatElevation, type UnitSystem } from '../domain/units';
import { ActivityChart } from './ActivityChart';

export interface ElevationProfileProps {
  activity: Activity;
  units?: UnitSystem;
  /** Said in place of the chart when the activity has no elevation, e.g. "These lines have no elevation". */
  emptyText: string;
  /** The point under the cursor (a point index of `activity`), or undefined when it leaves. */
  onHoverPoint?: (pointIndex: number | undefined) => void;
  /** A point clicked (or chosen with the keyboard) on the chart. */
  onSelectPoint?: (pointIndex: number | undefined) => void;
  /** A cursor set from outside; the chart's own hover or keyboard cursor is used when it is left out. */
  activePointIndex?: number;
}

/**
 * AV-1503 (TD-118). An elevation profile against distance for any activity, on the viewer's own chart
 * (`buildSeries`, `ActivityChart`), with the figures under it and the same figures as one sentence for a
 * screen reader. No point with an elevation, or every one 0 (as Google My Maps writes it), is not a
 * profile: `emptyText` says so instead of drawing a flat line. Only what the activity holds is charted;
 * nothing is looked up online.
 */
export function ElevationProfile({ activity, units = 'metric', emptyText, onHoverPoint, onSelectPoint, activePointIndex }: ElevationProfileProps) {
  // Kept with its activity: an edit or a new pick makes it another track, and the old index means nothing on it.
  const [cursor, setCursor] = useState<{ activity: Activity; index: number }>();
  const hovered = cursor?.activity === activity ? cursor.index : undefined;
  const series = useMemo(() => {
    const built = buildSeries(activity, 'elevation', 'distance');
    // A point with no elevation is a gap, not a line drawn across it.
    const samples = built.samples.map((sample, i, all) =>
      i > 0 && sample.pointIndex !== all[i - 1]!.pointIndex + 1 ? { ...sample, breakBefore: true as const } : sample,
    );
    return { ...built, samples };
  }, [activity]);
  if (series.isEmpty || series.samples.every((s) => s.y === 0)) {
    return <section className="prose"><p role="status">{emptyText}</p></section>;
  }

  const d = activity.derived;
  const figures: [string, string][] = [
    ['Distance', formatDistance(d?.distanceMeters, units)],
    ['Climb', formatElevation(d?.elevationGainMeters, units)],
    ['Descent', formatElevation(d?.elevationLossMeters, units)],
    ['Highest', formatElevation(d?.maxElevationMeters, units)],
    ['Lowest', formatElevation(d?.minElevationMeters, units)],
  ];
  const hover = (index: number | undefined) => {
    setCursor(index === undefined ? undefined : { activity, index });
    onHoverPoint?.(index);
  };

  return (
    <section className="prose" aria-label="Elevation profile">
      <p className="visually-hidden">
        Elevation profile: {figures.map(([label, value]) => `${label.toLowerCase()} ${value}`).join(', ')}.
      </p>
      <ActivityChart series={series} units={units} activePointIndex={activePointIndex ?? hovered} onHoverPoint={hover} onSelectPoint={onSelectPoint} />
      {/* Read once, as the sentence above. */}
      <dl className="summary__grid summary__grid--inline" aria-hidden="true">
        {figures.map(([label, value]) => (
          <div key={label} className="summary__stat">
            <dt className="summary__label">{label}</dt>
            <dd className="summary__value">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
