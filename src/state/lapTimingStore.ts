import { create } from 'zustand';
import type { Activity } from '../domain/activity';
import { MAX_SECTOR_LINES, isGate, type Gate, type LatLon } from '../domain/laps/gates';
import { readSavedSets, type SavedLineSet } from '../domain/laps/savedLines';
import type { TimingMode } from '../domain/laps/timing';

/**
 * AV-1303 (TD-111). The reader's timing lines for the open activity, and the drawing of the next
 * one. In memory; what is kept on the device is `domain/laps/savedLines.ts`, written by the panel.
 */
export type LineKey = 'start' | 'finish' | `sector:${number}`;

export interface Drawing {
  key: LineKey;
  /** The first end, once placed. */
  pending?: LatLon;
}

/** AV-1305 (TD-113). A lap by its position in a session's lap list: this activity's, or the other file's. */
export interface LapRef {
  session: 'this' | 'other';
  position: number;
}

export interface LapComparisonChoice {
  reference: LapRef;
  compared: LapRef;
  /** What the map's two markers go by: the same distance along the lap, or the same time into it. */
  markers: 'distance' | 'time';
}

interface LapTimingState {
  mode: TimingMode;
  /** Which laps are listed; undefined lets the activity decide (the logger's laps for motorsport). */
  source?: 'file' | 'lines';
  start?: Gate;
  finish?: Gate;
  sectors: Gate[];
  drawing?: Drawing;
  /** Where the map's centre is, for placing an end with the keyboard. */
  mapCenter?: LatLon;
  /** The id this set of lines is saved under, once it has one. */
  savedId?: string;
  /** The sets kept on this device, newest first (read from storage by `refreshSaved`). */
  saved: SavedLineSet[];
  /** AV-1305. The two laps being compared; absent while the comparison is closed. */
  comparison?: LapComparisonChoice;
  /** The comparison's cursor, metres along the lap: set by the charts, read by the map's markers. */
  cursorMeters?: number;
  /** AV-1305. A second file opened to compare with. Held in memory only: never saved, never sent. */
  other?: { fileName: string; activity: Activity };

  setMode: (mode: TimingMode) => void;
  setSource: (source: 'file' | 'lines') => void;
  beginDraw: (key: LineKey) => void;
  cancelDraw: () => void;
  /** A press on the map (or the map's centre) while drawing: the first end, then the second. */
  placePoint: (place: LatLon) => void;
  /** Set one end of a line from its coordinates. */
  setEnd: (key: LineKey, end: 'a' | 'b', place: LatLon) => void;
  remove: (key: LineKey) => void;
  load: (set: { id: string; mode: TimingMode; start: Gate; finish?: Gate; sectors: Gate[] }) => void;
  setSavedId: (id: string | undefined) => void;
  refreshSaved: () => void;
  setMapCenter: (place: LatLon) => void;
  openComparison: (choice: LapComparisonChoice) => void;
  /** Change the reference, the compared lap or what the markers go by. */
  changeComparison: (patch: Partial<LapComparisonChoice>) => void;
  closeComparison: () => void;
  setCursorMeters: (meters: number | undefined) => void;
  setOther: (other: { fileName: string; activity: Activity }) => void;
  removeOther: () => void;
  reset: () => void;
}

const empty = { start: undefined, finish: undefined, sectors: [] as Gate[], drawing: undefined, savedId: undefined };
/** The other session is timed by the lines, so it goes with them: closed along with any comparison that reads it. */
const noOther = { other: undefined, comparison: undefined, cursorMeters: undefined };
const usesOther = (comparison: LapComparisonChoice | undefined) => comparison?.reference.session === 'other' || comparison?.compared.session === 'other';

function put(state: LapTimingState, key: LineKey, gate: Gate): Partial<LapTimingState> {
  // A new start or finish line makes new laps: the comparison and the other session's timing are void.
  if (key === 'start') return { start: gate, ...noOther };
  if (key === 'finish') return { finish: gate, ...noOther };
  const index = Number(key.slice('sector:'.length));
  if (!Number.isInteger(index) || index < 0 || index > state.sectors.length || index >= MAX_SECTOR_LINES) return {};
  return { sectors: state.sectors.map((existing, k) => (k === index ? gate : existing)).concat(index === state.sectors.length ? [gate] : []) };
}

function current(state: LapTimingState, key: LineKey): Gate | undefined {
  return key === 'start' ? state.start : key === 'finish' ? state.finish : state.sectors[Number(key.slice('sector:'.length))];
}

export const useLapTimingStore = create<LapTimingState>((set, get) => ({
  mode: 'circuit',
  saved: [],
  ...empty,

  setMode(mode) {
    set({ mode, drawing: undefined, ...noOther });
  },
  // The laps listed change with the source, so a comparison of positions in the old list is closed.
  setSource(source) {
    set({ source, drawing: undefined, ...noOther });
  },
  beginDraw(key) {
    set({ drawing: { key } });
  },
  cancelDraw() {
    set({ drawing: undefined });
  },
  placePoint(place) {
    const { drawing } = get();
    if (!drawing) return;
    if (!drawing.pending) {
      set({ drawing: { ...drawing, pending: place } });
      return;
    }
    const gate: Gate = { a: drawing.pending, b: place };
    // Two clicks on one spot make no line: keep waiting for a second end.
    if (!isGate(gate)) return;
    set({ ...put(get(), drawing.key, gate), drawing: undefined });
  },
  setEnd(key, end, place) {
    const state = get();
    const gate = current(state, key);
    if (!gate) return;
    // An end that would make the line a point, or is not a place, is not taken.
    const moved = { ...gate, [end]: place } as unknown as Gate;
    if (isGate(moved)) set(put(state, key, moved));
  },
  remove(key) {
    const state = get();
    if (key === 'start') set({ start: undefined, drawing: undefined, ...noOther });
    else if (key === 'finish') set({ finish: undefined, drawing: undefined, ...noOther });
    else {
      const index = Number(key.slice('sector:'.length));
      set({ sectors: state.sectors.filter((_, k) => k !== index), drawing: undefined });
    }
  },
  load(saved) {
    set({ mode: saved.mode, start: saved.start, finish: saved.finish, sectors: saved.sectors, savedId: saved.id, drawing: undefined, ...noOther });
  },
  setSavedId(id) {
    set({ savedId: id });
  },
  refreshSaved() {
    set({ saved: readSavedSets() });
  },
  setMapCenter(place) {
    set({ mapCenter: place });
  },
  openComparison(choice) {
    set({ comparison: choice, cursorMeters: undefined });
  },
  changeComparison(patch) {
    const { comparison } = get();
    if (comparison) set({ comparison: { ...comparison, ...patch } });
  },
  closeComparison() {
    set({ comparison: undefined, cursorMeters: undefined });
  },
  setCursorMeters(meters) {
    set({ cursorMeters: meters });
  },
  setOther(other) {
    set({ other, comparison: usesOther(get().comparison) ? undefined : get().comparison });
  },
  removeOther() {
    set({ other: undefined, ...(usesOther(get().comparison) ? { comparison: undefined, cursorMeters: undefined } : {}) });
  },
  reset() {
    set({ source: undefined, mode: 'circuit', ...empty, ...noOther });
  },
}));
