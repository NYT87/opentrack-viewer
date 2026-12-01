import type { Activity } from '../domain/activity';
import type { Climb } from '../domain/climbs';
import { formatElevation, type UnitSystem } from '../domain/units';
import { MAX_SERIES_COLUMNS, projectSeries, type ProjectedSeries, type SeriesPoint } from './series';

/**
 * AV-1211. An activity's elevation, fitted into a unit box for the elevation
 * profile: along the activity on x, the height on y (down), with a cursor at
 * the moment shown.
 *
 * AV-1019 (TD-087). It is the series of elevation along distance (`projectSeries`):
 * the same projection a chart of any figure is made with, so a profile is a case
 * of a chart and draws the same pixels it always did. Along is measured as the
 * timeline's `progress` is (TD-041): by the recorded or derived distance where
 * the activity has one, else by time. A stretch with no elevation is a gap in the
 * line, not a line drawn across it.
 */
export type ProjectedProfile = ProjectedSeries;

/** The most points a profile is drawn with: two per column of a 1000 px box, the lowest and the highest. */
export const MAX_PROFILE_COLUMNS = MAX_SERIES_COLUMNS;

/** The profile of `activity`, or `undefined` when it has no two places with an elevation along it. */
export function projectProfile(activity: Activity): ProjectedProfile | undefined {
  return projectSeries(activity, (index) => activity.points[index]!.elevationMeters, 'distance', { fallbackToTime: true });
}

/**
 * AV-1036 (TD-108). The line's stretch under each climb, as closed-area outlines for the shading: the
 * runs' points from the climb's start to its top on the profile's own distance axis. Empty where the profile is along time (no distance, so no climbs to place).
 */
export function climbShading(profile: ProjectedProfile, climbs: Climb[]): SeriesPoint[][] {
  if (profile.axis !== 'distance' || profile.last <= profile.first) return [];
  const span = profile.last - profile.first;
  const shapes: SeriesPoint[][] = [];
  for (const climb of climbs) {
    const from = (climb.startDistance - profile.first) / span;
    const to = (climb.topDistance - profile.first) / span;
    for (const run of profile.runs) {
      const inside = run.filter(([x]) => x >= from && x <= to);
      if (inside.length < 2) continue;
      shapes.push(inside);
    }
  }
  return shapes;
}

/** AV-1036. A distance for the profile's text: "1.2 km" or "850 m", "0.7 mi" or "400 ft". */
function climbDistanceText(meters: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const miles = meters / 1609.344;
    return miles < 0.1 ? `${Math.round(meters / 0.3048)} ft` : `${miles.toFixed(1)} mi`;
  }
  return Math.round(meters) < 950 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

/** AV-1036. What the profile writes beside the cursor on a climb: "1.2 km · 85 m to the top". */
export function climbToTopText(distanceLeftMeters: number, heightLeftMeters: number, units: UnitSystem): string {
  return `${climbDistanceText(distanceLeftMeters, units)} · ${formatElevation(heightLeftMeters, units)} to the top`;
}
