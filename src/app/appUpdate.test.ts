import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startAppUpdates, useAppUpdateStore } from './appUpdate';

class FakeWorker extends EventTarget {
  state = 'installed';
  postMessage = vi.fn();
}

/** A page whose worker already has a newer one waiting behind it. */
function start({ controller = {} as object | null, waiting = new FakeWorker() as FakeWorker | null } = {}) {
  const registration = Object.assign(new EventTarget(), { waiting, installing: null as FakeWorker | null, update: vi.fn(async () => {}) });
  const container = Object.assign(new EventTarget(), { controller, register: vi.fn(async () => registration) });
  const reload = vi.fn();
  return { registration, container, reload, waiting, run: () => startAppUpdates(container as unknown as ServiceWorkerContainer, '/app/', reload) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const asked = () => useAppUpdateStore.getState().reload;

let held: { name: string }[] = [];
beforeEach(() => {
  held = [];
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: vi.fn(async (name: string) => void held.push({ name })), query: async () => ({ held }) } });
  useAppUpdateStore.getState().dismiss();
});
afterEach(() => Reflect.deleteProperty(navigator, 'locks'));

describe('a new version of the app', () => {
  it('is taken at once by a page nobody has used', async () => {
    const page = start();
    page.run();
    await settle();
    expect(page.waiting!.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    page.container.dispatchEvent(new Event('controllerchange'));
    expect(page.reload).toHaveBeenCalledOnce();
    expect(asked()).toBeUndefined();
  });

  it('is asked about once the page is in use, and taken only when accepted', async () => {
    const page = start();
    page.run();
    window.dispatchEvent(new Event('keydown'));
    await settle();
    expect(page.waiting!.postMessage).not.toHaveBeenCalled();
    asked()!();
    expect(page.waiting!.postMessage).toHaveBeenCalled();
    page.container.dispatchEvent(new Event('controllerchange'));
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it('is asked about when another tab is in use', async () => {
    held = [{ name: 'opentrack-viewer:in-use' }];
    const page = start();
    page.run();
    await settle();
    expect(page.waiting!.postMessage).not.toHaveBeenCalled();
    expect(asked()).toBeDefined();
  });

  it('taken in another tab does not reload one in use', async () => {
    const page = start({ waiting: null });
    page.run();
    window.dispatchEvent(new Event('drop'));
    page.container.dispatchEvent(new Event('controllerchange'));
    expect(page.reload).not.toHaveBeenCalled();
    asked()!();
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it('is not what a first visit gets', async () => {
    const page = start({ controller: null, waiting: null });
    page.run();
    page.container.dispatchEvent(new Event('controllerchange'));
    await settle();
    expect(page.reload).not.toHaveBeenCalled();
    expect(asked()).toBeUndefined();
  });

  it('is looked for again when the tab is returned to, and found while it installs', async () => {
    const page = start({ waiting: null });
    page.run();
    await settle();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(page.registration.update).toHaveBeenCalled();
    const worker = new FakeWorker();
    worker.state = 'installing';
    page.registration.installing = worker;
    page.registration.dispatchEvent(new Event('updatefound'));
    await settle();
    expect(worker.postMessage).not.toHaveBeenCalled();
    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    await settle();
    expect(worker.postMessage).toHaveBeenCalled();
  });
});
