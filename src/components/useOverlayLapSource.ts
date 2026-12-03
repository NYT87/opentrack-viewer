import { useMemo } from 'react';
import type { Activity } from '../domain/activity';
import { readSavedSets } from '../domain/laps/savedLines';
import { resolveOverlayLapSource, type OverlayLapOrigin, type OverlayLapSource } from '../overlay/laps';
import { useLapTimingStore } from '../state/lapTimingStore';
import { useOverlayStore } from '../state/overlayStore';

/**
 * AV-1304 (TD-112). The laps the overlay times by, resolved once on the page: the file's laps for a motorsport
 * log that states two or more (unless the viewer's *Lap timing* chose *My lines*), else the viewer's lines when the
 * route crosses their start line, else the newest saved set whose start line it crosses. Every timeline that draws a
 * moment (the preview, the canvas, every export and its worker, the map video) is given this, so they agree. The
 * saved sets are read from this device's storage when the activity changes, which is the only time they are asked for.
 * AV-1403 (TD-121): for the activity a Track session hand-over resolved the laps of, those are returned as handed over.
 */
export function useOverlayLapSource(activity: Activity | undefined): { source: OverlayLapSource | undefined; from: OverlayLapOrigin } {
  const chosen = useLapTimingStore((state) => state.source);
  const mode = useLapTimingStore((state) => state.mode);
  const start = useLapTimingStore((state) => state.start);
  const finish = useLapTimingStore((state) => state.finish);
  const sectors = useLapTimingStore((state) => state.sectors);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again for another activity, not on every render
  const saved = useMemo(() => readSavedSets(), [activity]);
  const handed = useOverlayStore((state) => state.handedLaps);
  return useMemo(() => {
    if (activity && handed?.activity === activity) return { source: handed.source, from: handed.from };
    const { source, from } = resolveOverlayLapSource(activity, { chosen, lines: { mode, start, finish, sectors }, saved });
    return { source, from };
  }, [activity, chosen, mode, start, finish, sectors, saved, handed]);
}
