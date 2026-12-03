import { createActivityStore } from './activityStore';

/**
 * AV-1401 (TD-115). The Track session page's own open activity, independent of the viewer's
 * (`useActivityStore`): the same actions and states, made by the same function.
 */
export const useTrackSessionStore = createActivityStore();
