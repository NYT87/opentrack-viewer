import { useNavigate } from 'react-router-dom';
import { ROUTES } from '../app/routes';
import type { Activity } from '../domain/activity';
import { timingSamples } from '../domain/laps/crossings';
import { useTrackSessionStore } from '../state/trackSessionStore';

/**
 * Whether the viewer offers the activity to the Track session page: a motorsport log, or any file with laps, and
 * a timed route, which is what the page is laid out around (points with a position and a time at once).
 */
export const isTrackSession = (activity: Activity): boolean =>
  (activity.metadata.sport === 'motorsport' || (activity.laps?.length ?? 0) > 0) && timingSamples(activity.points).length >= 2;

/**
 * AV-1401 (TD-115). "Open as a track session": hands the viewer's activity to the Track session page, in memory
 * only (§5). The page's store gets the activity object itself, which is the copy: activities are never changed
 * in place (a sport set by hand makes a new one), so the viewer keeps its own and the two go their ways.
 */
export function TrackSessionLink({ activity }: { activity: Activity }) {
  const navigate = useNavigate();
  const setActivity = useTrackSessionStore((state) => state.setActivity);
  if (!isTrackSession(activity)) return null;
  return (
    <button
      type="button"
      className="button"
      onClick={() => {
        setActivity(activity);
        navigate(ROUTES.trackSession);
      }}
    >
      Open as a track session
    </button>
  );
}
