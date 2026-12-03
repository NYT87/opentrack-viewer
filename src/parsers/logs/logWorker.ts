/// <reference lib="webworker" />
import { isActivityError } from '../../domain/errors';
import { runLog, type LogRequest } from './runLog';

/**
 * AV-1302 (TD-110). Reads a CSV, VBO, NMEA or BRD log off the page's thread: the file arrives by structured
 * clone, progress goes back as fractions, and the page stops a read by terminating the worker.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<LogRequest>) => {
  runLog(event.data, (fraction) => scope.postMessage({ type: 'progress', fraction })).then(
    (activity) => scope.postMessage({ type: 'done', activity }),
    (error: unknown) =>
      scope.postMessage({
        type: 'error',
        code: isActivityError(error) ? error.code : 'invalid_log',
        message: error instanceof Error ? error.message : 'The log could not be read.',
      }),
  );
};
