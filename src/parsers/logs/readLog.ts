import type { Activity } from '../../domain/activity';
import { ActivityError, type ActivityErrorCode } from '../../domain/errors';
import { runLog, type LogRequest } from './runLog';

type WorkerMessage =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; activity: Activity }
  | { type: 'error'; code: ActivityErrorCode; message: string };

const stopped = () => new ActivityError('extraction_cancelled', 'Reading the log was stopped.');

/**
 * AV-1302 (TD-110). Reads a log in a module worker, with progress, and stops it when `signal` aborts (the
 * worker is terminated, so a read in the middle of a large file ends at once). Where there is no worker
 * (a test's DOM), the same read runs in place and checks the signal as it goes.
 */
export function readLog(
  request: LogRequest,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<Activity> {
  const { onProgress, signal } = options;
  if (signal?.aborted) return Promise.reject(stopped());
  // A read that can be stopped says so at once, so the page can offer Stop before the first row is done.
  onProgress?.(0);
  if (typeof Worker === 'undefined') return runLog(request, onProgress, signal);

  return new Promise<Activity>((resolve, reject) => {
    const worker = new Worker(new URL('./logWorker.ts', import.meta.url), { type: 'module' });
    const finish = () => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    const abort = () => {
      finish();
      reject(stopped());
    };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.type === 'progress') return onProgress?.(message.fraction);
      finish();
      if (message.type === 'done') resolve(message.activity);
      else reject(new ActivityError(message.code, message.message));
    };
    worker.onerror = () => {
      finish();
      reject(new ActivityError('invalid_log', 'The log could not be read.'));
    };
    worker.postMessage(request);
  });
}
