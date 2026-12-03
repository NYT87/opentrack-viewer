import { useMemo } from 'react';
import type { LapComparison } from '../domain/laps/compare';
import { cornerFigures, type Corner, type CornerFigures } from '../domain/laps/corners';
import { MISSING, METERS_PER_FOOT, speedUnitLabel, toDisplaySpeed, type UnitSystem } from '../domain/units';

/**
 * AV-1402 (TD-120). The corners of the reference lap and what each lap did in them: entry speed, braking point,
 * minimum speed and exit speed, in the reader's units. While comparing, each corner has the reference's row, the
 * compared lap's and their difference (compared less reference). A corner's button picks it (`aria-pressed`) and
 * *Whole lap* clears it; what a pick does is the page's.
 */
export function CornerTable({
  corners,
  aligned,
  reference,
  compared,
  units,
  selected,
  onSelect,
}: {
  corners: Corner[];
  aligned: LapComparison;
  reference: string;
  compared?: string;
  units: UnitSystem;
  selected: number | undefined;
  onSelect: (number: number | undefined) => void;
}) {
  const figures = useMemo(
    () =>
      corners.map((corner) => ({
        corner,
        reference: cornerFigures(aligned.rows, corner, 'reference', aligned.brakeUnit),
        compared: cornerFigures(aligned.rows, corner, 'compared', aligned.brakeUnit),
      })),
    [corners, aligned],
  );
  const label = speedUnitLabel(units);
  const speed = (value: number | undefined) => (value === undefined ? MISSING : `${toDisplaySpeed(value, units).toFixed(1)} ${label}`);
  // Metres or feet throughout (not `formatDistance`, which goes to 10 m steps past a kilometre): a braking point is read to the metre.
  const distance = (meters: number) => (units === 'imperial' ? `${Math.round(meters / METERS_PER_FOOT)} ft` : `${Math.round(meters)} m`);
  const braking = (value: number | undefined) => (value === undefined ? MISSING : distance(value));
  const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '');
  const speedGap = (a: number | undefined, b: number | undefined) => {
    if (a === undefined || b === undefined) return MISSING;
    const diff = Number((toDisplaySpeed(b, units) - toDisplaySpeed(a, units)).toFixed(1));
    return `${sign(diff)}${Math.abs(diff).toFixed(1)} ${label}`;
  };
  // Only from the same channel: a brake and a G threshold are not the same moment.
  const brakeGap = (a: CornerFigures, b: CornerFigures) => {
    if (a.brakingMeters === undefined || b.brakingMeters === undefined || a.brakingBy !== b.brakingBy) return MISSING;
    const diff = b.brakingMeters - a.brakingMeters;
    return `${sign(Math.round(diff))}${distance(Math.abs(diff))}`;
  };
  const cells = (f: CornerFigures) => [speed(f.entrySpeed), braking(f.brakingMeters), speed(f.minSpeed), speed(f.exitSpeed)];

  return (
    <>
      <div className="corners__bar">
        <button type="button" className="button" aria-pressed={selected === undefined} onClick={() => onSelect(undefined)}>
          Whole lap
        </button>
        <span className="laps__note">Pick a corner to zoom the map and the charts to it.</span>
      </div>
      <div className="laps__scroll">
        <table className="laps__table lap-timing__table corners__table" data-testid="corner-table">
          <caption className="laps__note">
            Corners of {reference}, numbered along the lap. Braking point is the distance along the lap where braking starts.
            {compared ? ' Difference is the compared lap less the reference; a positive braking point is braking later, shown only where both laps\' braking came from the same channel.' : ''}
          </caption>
          <thead>
            <tr>
              <th scope="col">Corner</th>
              <th scope="col">Apex at</th>
              {compared && <th scope="col">Lap</th>}
              <th scope="col">Entry speed</th>
              <th scope="col">Braking point</th>
              <th scope="col">Minimum speed</th>
              <th scope="col">Exit speed</th>
            </tr>
          </thead>
          {figures.map(({ corner, reference: a, compared: b }) => {
            const isSelected = selected === corner.number;
            const head = (
              <>
                <th scope={compared ? 'rowgroup' : 'row'} rowSpan={compared ? 3 : 1}>
                  <button type="button" className="laps__select" aria-pressed={isSelected} onClick={() => onSelect(isSelected ? undefined : corner.number)}>
                    Corner {corner.number}
                  </button>
                </th>
                <td rowSpan={compared ? 3 : 1}>{distance(corner.apexMeters)}</td>
              </>
            );
            return (
              <tbody key={corner.number} className={isSelected ? 'corners__corner is-selected' : 'corners__corner'}>
                <tr>
                  {head}
                  {compared && <th scope="row">{reference}</th>}
                  {cells(a).map((text, k) => (
                    <td key={k}>{text}</td>
                  ))}
                </tr>
                {compared && (
                  <>
                    <tr>
                      <th scope="row">{compared}</th>
                      {cells(b).map((text, k) => (
                        <td key={k}>{text}</td>
                      ))}
                    </tr>
                    <tr className="corners__difference">
                      <th scope="row">Difference</th>
                      <td>{speedGap(a.entrySpeed, b.entrySpeed)}</td>
                      <td>{brakeGap(a, b)}</td>
                      <td>{speedGap(a.minSpeed, b.minSpeed)}</td>
                      <td>{speedGap(a.exitSpeed, b.exitSpeed)}</td>
                    </tr>
                  </>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
    </>
  );
}
