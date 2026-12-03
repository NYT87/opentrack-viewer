import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Activity, ActivityPointRange } from '../domain/activity';
import { sliceActivity } from '../domain/activitySlice';
import { ROUTES } from '../app/routes';
import { readSavedSets } from '../domain/laps/savedLines';
import { resolveOverlayLapSource } from '../overlay/laps';
import { useLapTimingStore } from '../state/lapTimingStore';
import { useMapImageStore } from '../state/mapImageStore';
import { mapVideoRefusal } from '../state/mapVideoStore';
import { useOverlayStore } from '../state/overlayStore';
import { ExportPanel } from './ExportPanel';
import { MapVideoLink } from './MapVideoLink';

interface TrackSessionLinksProps {
  activity: Activity;
  /** The selected lap's points (the lap picked in the table, else the best), when it has any. */
  lapRange?: ActivityPointRange;
  /** "Lap 2 (best)": how the page names that lap. */
  lapName?: string;
}

/**
 * AV-1403 (TD-121). *Use this session*: from the Track session page to an overlay, a map video or an exported
 * lap. Each hands over the page's activity (or the lap's slice) and leaves the page's own session open; held in
 * memory only, like every handoff (§5).
 */
export function TrackSessionLinks({ activity, lapRange, lapName }: TrackSessionLinksProps) {
  const id = useId();
  const navigate = useNavigate();
  const setActivity = useOverlayStore((state) => state.setActivity);
  const setCanvasMode = useOverlayStore((state) => state.setCanvasMode);
  const setMapImage = useMapImageStore((state) => state.setChosen);
  const setPendingStartLayout = useOverlayStore((state) => state.setPendingStartLayout);
  const [onlyLap, setOnlyLap] = useState(false);

  const lapSlice = useMemo(() => {
    const slice = lapRange ? sliceActivity(activity, lapRange) : undefined;
    return slice?.ok ? slice.activity : undefined;
  }, [activity, lapRange]);
  const lapLabel = lapName ?? 'selected lap';
  const mapActivity = onlyLap && lapSlice ? lapSlice : activity;
  const refusal = mapVideoRefusal(mapActivity);

  return (
    <section className="box track-session__links" aria-label="Use this session">
      <h3 className="laps__title">Use this session</h3>

      <div className="export">
        <h4 className="export__title">Overlay</h4>
        <p className="export__body">
          Opens the overlay page with this session on a canvas in the Motorsport layout, lined up with a video if one
          is already there. Drawn in this tab, and nothing is uploaded.
        </p>
        <p>
          <button
            type="button"
            className="button"
            onClick={() => {
              // The same activity again keeps the sync the reader made against a video (setActivity zeroes the offset).
              const { source } = useOverlayStore.getState();
              if (source.activity !== activity || source.activityOrigin !== 'hand' || source.focusedSection) setActivity(activity, 'hand');
              // The lap timing box lets its lines go when this page is left: the laps as the page has them go along.
              const timing = useLapTimingStore.getState();
              const { source: lapSource, from } = resolveOverlayLapSource(activity, {
                chosen: timing.source,
                lines: { mode: timing.mode, start: timing.start, finish: timing.finish, sectors: timing.sectors },
                saved: readSavedSets(),
              });
              useOverlayStore.getState().setHandedLaps({ activity, source: lapSource, from });
              setCanvasMode(true);
              setMapImage(false); // a map image chosen earlier would take the page from the canvas
              setPendingStartLayout('motorsport');
              navigate(ROUTES.overlays);
            }}
          >
            Make an overlay
          </button>
        </p>
      </div>

      <div className="export">
        <h4 className="export__title">Map video</h4>
        <p className="export__body">
          Makes a short video of the route drawing itself over a map, on its own page. Nothing is uploaded.
        </p>
        {lapSlice && (
          <label className="export__choice" htmlFor={id}>
            <input id={id} type="checkbox" checked={onlyLap} onChange={(event) => setOnlyLap(event.target.checked)} />
            Only {lapLabel}
          </label>
        )}
        {refusal ? (
          <p className="export__note">{refusal.message}</p>
        ) : (
          <p>
            <MapVideoLink activity={mapActivity} origin="trackSession" />
          </p>
        )}
      </div>

      <ExportPanel activity={activity} selectedRange={lapSlice ? lapRange : undefined} sectionLabel={lapLabel} titleLevel="h4" />
    </section>
  );
}
