import { describe, expect, it } from 'vitest';
import { readFixture } from '../test/helpers/fixtures';
import { pickedLinesToActivity } from './kmlActivity';
import { EMPTY_PROJECT, allLines, openKml } from './kmlLayers';

const project = openKml(EMPTY_PROJECT, readFixture('elevation-two-lines.kml'), 'two.kml').project;
const [climb, ridge] = allLines(project).map((x) => x.feature.id);

describe('pickedLinesToActivity (AV-1503, AV-1504)', () => {
  it('joins the picked lines in order, keeps each altitude as elevation and names the first', () => {
    const a = pickedLinesToActivity(project, [climb!, ridge!])!;
    // The shared end point is not doubled.
    expect(a.points.map((p) => p.elevationMeters)).toEqual([100, 130, 120, 160, 140]);
    expect(a.points.map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(a.metadata.name).toBe('Climb and 1 more');
    expect(a.source).toMatchObject({ format: 'kml', fileName: 'KML layers' });
    expect(a.points[0]!.time).toBeUndefined();
    expect(a.derived).toMatchObject({ elevationGainMeters: 70, elevationLossMeters: 30, maxElevationMeters: 160, minElevationMeters: 100 });
    expect(a.derived!.distanceMeters).toBeCloseTo(444.8, 0);
  });

  it('follows the pick order, reversing a line to meet the one before it', () => {
    const a = pickedLinesToActivity(project, [ridge!, climb!])!;
    expect(a.metadata.name).toBe('Ridge and 1 more');
    expect(a.points.map((p) => p.elevationMeters)).toEqual([140, 160, 120, 130, 100]);
  });

  it('names one line after itself, and leaves out ids that are gone', () => {
    expect(pickedLinesToActivity(project, [ridge!, 999])!.metadata.name).toBe('Ridge');
    expect(pickedLinesToActivity(project, [999])).toBeUndefined();
    expect(pickedLinesToActivity(project, [])).toBeUndefined();
  });
});
