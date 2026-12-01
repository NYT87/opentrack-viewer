import { create } from 'zustand';
import type { ColumnMapping } from '../parsers/csv/fields';

/** AV-1302 (TD-110). What the mapping step is shown: the start of the file and what was told of it. */
export interface MappingRequest {
  fileName: string;
  /** The first lines of the file, cut at a line end. */
  headText: string;
  delimiter: string;
  decimal: '.' | ',';
}

interface ColumnMappingState {
  /** The request being answered: the first of the queue. */
  pending?: MappingRequest;
  /** Counts requests shown, so each one gets a fresh dialog even when it follows another at once. */
  serial: number;
  /** Resolves to the reader's mapping, or `undefined` when they cancel or the signal aborts. Requests are answered one at a time, in order (a track merge reads several files together). */
  requestMapping: (request: MappingRequest, signal?: AbortSignal) => Promise<ColumnMapping | undefined>;
  submit: (mapping: ColumnMapping) => void;
  /** Cancels the request being answered. */
  cancel: () => void;
}

interface Waiting {
  request: MappingRequest;
  done: (mapping: ColumnMapping | undefined) => void;
}

const queue: Waiting[] = [];

/**
 * AV-1302 (TD-110). The one mapping step: the CSV parser asks, `ColumnMappingDialog` (mounted once in the
 * shell) answers. Every caller of `parseActivityFile` therefore gets the step without knowing about it.
 */
export const useColumnMappingStore = create<ColumnMappingState>((set) => {
  const show = () =>
    set((state) => ({ pending: queue[0]?.request, serial: queue[0] ? state.serial + 1 : state.serial }));
  const answer = (mapping: ColumnMapping | undefined) => queue[0]?.done(mapping);
  return {
    serial: 0,
    requestMapping(request, signal) {
      return new Promise((resolve) => {
        const entry: Waiting = {
          request,
          done: (mapping) => {
            signal?.removeEventListener('abort', onAbort);
            const wasFirst = queue[0] === entry;
            const at = queue.indexOf(entry);
            if (at >= 0) queue.splice(at, 1);
            resolve(mapping);
            if (wasFirst) show();
          },
        };
        const onAbort = () => entry.done(undefined);
        if (signal?.aborted) return resolve(undefined);
        signal?.addEventListener('abort', onAbort, { once: true });
        queue.push(entry);
        if (queue.length === 1) show();
      });
    },
    submit: answer,
    cancel: () => answer(undefined),
  };
});

export const requestMapping = (request: MappingRequest, signal?: AbortSignal) =>
  useColumnMappingStore.getState().requestMapping(request, signal);
