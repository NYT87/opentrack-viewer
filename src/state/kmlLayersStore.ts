import { create } from 'zustand';
import { activityToKmlLines } from '../kml/kmlActivity';
import type { KmlCoord } from '../kml/kmlGeometry';
import { EMPTY_PROJECT, addTrackFile, type KmlProject } from '../kml/kmlLayers';
import type { Activity } from '../domain/activity';

/** What a visit to another page must not lose. */
interface KmlLayersData {
  project: KmlProject;
  /** The lines picked in Tracks, in pick order. */
  selLines: number[];
  /** Links to data online that an opened file holds in place of its own. */
  links: { file: string; href: string }[];
  /** Every point moved or removed, as the line before and after it, latest last, for Undo. */
  pointEdits: { id: number; before: KmlCoord[]; after: KmlCoord[] }[];
}

interface KmlLayersState extends KmlLayersData {
  /** Another number after each `clear`: ids start again then, so nothing the page held may outlive it. */
  session: number;
  /** Sets one field, to a value or by a change to the one held now. */
  update: <K extends keyof KmlLayersData>(field: K, next: KmlLayersData[K] | ((held: KmlLayersData[K]) => KmlLayersData[K])) => void;
  /** Adds a planned track as a file of its own, its lines picked. */
  addTrack: (activity: Activity, name: string) => void;
  /** Closes every file and forgets all the page's work. */
  clear: () => void;
}

const EMPTY: KmlLayersData = { project: EMPTY_PROJECT, selLines: [], links: [], pointEdits: [] };

/**
 * What the KML layers page holds, kept while another page is open. In memory
 * only, like the viewer's activity and the route draft: a reload empties it.
 */
export const useKmlLayersStore = create<KmlLayersState>((set) => ({
  ...EMPTY,
  session: 0,
  update: (field, next) => set((state) => ({ [field]: typeof next === 'function' ? next(state[field]) : next })),
  addTrack: (activity, name) =>
    set(({ project }) => {
      const next = addTrackFile(project, 'Route Builder', name, activityToKmlLines(activity));
      return { project: next, selLines: next.layers.at(-1)!.features.map((f) => f.id) };
    }),
  clear: () => set((state) => ({ ...EMPTY, session: state.session + 1 })),
}));
