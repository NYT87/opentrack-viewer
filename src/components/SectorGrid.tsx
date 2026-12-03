import { MISSING, formatGap, formatLapTime } from '../domain/units';
import { sectorGrid } from '../domain/laps/sectorGrid';
import type { TimingResult } from '../domain/laps/timing';

/**
 * AV-1402 (TD-120). The sector grid: a row per timed lap, a column per sector, each cell its time and its gap to the
 * column's best, the best said in words, then the theoretical best and each lap's gap to it. Where the lap table
 * lists times, this is for seeing where a lap was lost.
 */
export function SectorGrid({ result }: { result: TimingResult }) {
  const grid = sectorGrid(result);
  if (!grid) return null;
  const sectors = Array.from({ length: grid.sectorCount }, (_, k) => k);
  return (
    <div className="laps__scroll" data-testid="sector-grid">
      <table className="laps__table lap-timing__table sector-grid">
        <caption className="laps__note">Sector times by lap, each with its gap to the best time in that sector.</caption>
        <thead>
          <tr>
            <th scope="col">Lap</th>
            {sectors.map((k) => (
              <th scope="col" key={k}>
                Sector {k + 1}
              </th>
            ))}
            <th scope="col">Lap time</th>
            <th scope="col">Gap to theoretical best</th>
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((row) => (
            <tr key={row.position}>
              <th scope="row">{row.name}</th>
              {row.sectors.map((cell, k) => (
                <td key={k}>
                  {formatLapTime(cell.seconds)}
                  {cell.best ? (
                    <strong className="lap-timing__best"> best</strong>
                  ) : (
                    cell.gap !== undefined && <span className="sector-grid__gap"> {formatGap(cell.gap).replace(' s', '')}</span>
                  )}
                </td>
              ))}
              <td>{formatLapTime(row.seconds)}</td>
              <td>{row.gapToTheoretical === undefined ? MISSING : formatGap(row.gapToTheoretical).replace(' s', '')}</td>
            </tr>
          ))}
          <tr className="lap-timing__theoretical">
            <th scope="row">Theoretical best</th>
            {grid.theoretical.sectors.map((seconds, k) => (
              <td key={k}>{formatLapTime(seconds)}</td>
            ))}
            <td>{formatLapTime(grid.theoretical.seconds)}</td>
            <td>{MISSING}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
