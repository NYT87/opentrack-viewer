import type { TimingResult } from './timing';
import { lapName } from './timing';

/**
 * AV-1402 (TD-120). The sector grid, pure: the timing result in, a row per timed lap with each sector's time and its
 * gap to the column's best, and the theoretical best. The bests are the result's own (`bestSectors`), so the grid and
 * the lap table agree; a lap with no sector times (a sector line not crossed in order, a file's own lap) has none.
 */
export interface SectorCell {
  seconds?: number;
  /** Seconds behind the column's best; 0 for the best itself. */
  gap?: number;
  best: boolean;
}

export interface SectorGridRow {
  /** Position in `TimingResult.laps`. */
  position: number;
  name: string;
  seconds: number;
  sectors: SectorCell[];
  /** The lap's time less the theoretical best; with no theoretical best, undefined. */
  gapToTheoretical?: number;
}

export interface SectorGrid {
  sectorCount: number;
  rows: SectorGridRow[];
  /** The best of each sector (undefined where no lap has one) and their sum, when every sector has one. */
  theoretical: { sectors: (number | undefined)[]; seconds?: number };
}

const ms = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** The grid, or undefined when the timing has no sector lines or no timed lap. */
export function sectorGrid(result: TimingResult): SectorGrid | undefined {
  const count = result.bestSectors.length;
  if (count === 0) return undefined;
  const rows = result.laps.flatMap((lap, position): SectorGridRow[] => {
    if (lap.seconds === undefined) return [];
    return [
      {
        position,
        name: lapName(lap),
        seconds: lap.seconds,
        sectors: Array.from({ length: count }, (_, k) => {
          const seconds = lap.sectors[k];
          const best = result.bestSectors[k]?.seconds;
          return seconds === undefined || best === undefined ? { seconds, best: false } : { seconds, gap: ms(seconds - best), best: seconds === best };
        }),
        gapToTheoretical: result.theoreticalBest === undefined ? undefined : ms(lap.seconds - result.theoreticalBest),
      },
    ];
  });
  if (rows.length === 0) return undefined;
  return { sectorCount: count, rows, theoretical: { sectors: result.bestSectors.map((best) => best?.seconds), seconds: result.theoreticalBest } };
}
