import { create } from 'zustand';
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
  reset: () => void;
}

const empty = { start: undefined, finish: undefined, sectors: [] as Gate[], drawing: undefined, savedId: undefined };

function put(state: LapTimingState, key: LineKey, gate: Gate): Partial<LapTimingState> {
  if (key === 'start') return { start: gate };
  if (key === 'finish') return { finish: gate };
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
    set({ mode, drawing: undefined });
  },
  setSource(source) {
    set({ source, drawing: undefined });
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
    if (key === 'start') set({ start: undefined, drawing: undefined });
    else if (key === 'finish') set({ finish: undefined, drawing: undefined });
    else {
      const index = Number(key.slice('sector:'.length));
      set({ sectors: state.sectors.filter((_, k) => k !== index), drawing: undefined });
    }
  },
  load(saved) {
    set({ mode: saved.mode, start: saved.start, finish: saved.finish, sectors: saved.sectors, savedId: saved.id, drawing: undefined });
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
  reset() {
    set({ source: undefined, mode: 'circuit', ...empty });
  },
}));
