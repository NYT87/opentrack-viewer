import { create } from 'zustand';

/** Set once a newer version is ready and this tab has work a reload would lose. */
export const useAppUpdateStore = create<{ reload: (() => void) | undefined; dismiss: () => void }>((set) => ({
  reload: undefined,
  dismiss: () => set({ reload: undefined }),
}));

/** Held by every tab the reader has used: files are kept in memory, and a reload would lose them. */
const IN_USE = 'opentrack-viewer:in-use';

/**
 * Registers the service worker and brings in a new version when one is deployed.
 * The worker serves the cached version first, so without this a new one shows only
 * on a later visit. A page nobody has used yet reloads into it at once; otherwise
 * the reader is asked. The new worker waits meanwhile, since taking over deletes
 * the files the open version may still have to load.
 */
export function startAppUpdates(container: ServiceWorkerContainer, base: string, reload = () => window.location.reload()): void {
  let used = false;
  const use = () => {
    if (used) return;
    used = true;
    void navigator.locks?.request(IN_USE, { mode: 'shared' }, () => new Promise(() => {}));
  };
  for (const type of ['pointerdown', 'keydown', 'drop']) window.addEventListener(type, use, { capture: true });

  const ask = (apply: () => void) => useAppUpdateStore.setState({ reload: apply });

  let accepted = false;
  const onWaiting = async (worker: ServiceWorker) => {
    const apply = () => {
      accepted = true;
      // Already taken over from another tab: there is no change of worker to wait for.
      if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
      else reload();
    };
    const { held } = (await navigator.locks?.query()) ?? {};
    if (used || held?.some((lock) => lock.name === IN_USE)) ask(apply);
    else apply();
  };

  // The first worker taking charge of the page is no update.
  let controlled = !!container.controller;
  container.addEventListener('controllerchange', () => {
    if (!controlled) controlled = true;
    else if (accepted || !used) reload();
    else ask(reload);
  });

  container
    .register(`${base}sw.js`, { scope: base })
    .then((registration) => {
      const watch = (worker: ServiceWorker) => {
        const check = () => {
          if (worker.state === 'installed' && container.controller) void onWaiting(worker);
        };
        worker.addEventListener('statechange', check);
        check();
      };
      if (registration.waiting) watch(registration.waiting);
      if (registration.installing) watch(registration.installing);
      registration.addEventListener('updatefound', () => registration.installing && watch(registration.installing));
      // The browser looks for a new version on a page load only: a tab left open looks when it is returned to.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      });
    })
    // Blocked or offline: the app works without it.
    .catch(() => {});
}
