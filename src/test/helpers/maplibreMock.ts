import { vi } from 'vitest';

type Listener = (...args: unknown[]) => void;

/**
 * Records the worker URL the component registers. MapLibre resolves its worker
 * from `import.meta.url` at runtime, so the app must override it explicitly or
 * GeoJSON sources silently never load.
 */
export const setWorkerUrl = vi.fn();

/** A minimal MapLibre stand-in: jsdom has no WebGL, so the real Map cannot run. */
export class FakeMap {
  static instances: FakeMap[] = [];

  readonly options: Record<string, unknown>;
  readonly sources = new Map<string, { data: unknown; setData: (data: unknown) => void }>();
  readonly layers: Record<string, unknown>[] = [];
  readonly fitBoundsCalls: unknown[][] = [];
  readonly easeToCalls: unknown[] = [];
  readonly styles: unknown[] = [];
  readonly layoutProperties: Record<string, unknown> = {};
  readonly paintProperties: Record<string, unknown> = {};
  setStyleCalls = 0;
  removed = false;

  private listeners: { event: string; layer?: string; handler: Listener }[] = [];
  private styleLoaded = false;
  private hasLoadedOnce = false;

  constructor(options: Record<string, unknown>) {
    this.options = options;
    this.styles.push(options.style);
    FakeMap.instances.push(this);
  }

  addControl(): this {
    return this;
  }

  on(event: string, layerOrHandler: string | Listener, maybeHandler?: Listener): this {
    if (typeof layerOrHandler === 'function') {
      this.listeners.push({ event, handler: layerOrHandler });
    } else if (maybeHandler) {
      this.listeners.push({ event, layer: layerOrHandler, handler: maybeHandler });
    }
    return this;
  }

  off(event: string, layerOrHandler: string | Listener, maybeHandler?: Listener): this {
    const handler = typeof layerOrHandler === 'function' ? layerOrHandler : maybeHandler;
    this.listeners = this.listeners.filter(
      (entry) => !(entry.event === event && entry.handler === handler),
    );
    return this;
  }

  /** Drives handlers the component registered, as the real map would. */
  emit(event: string, payload?: unknown, layer?: string): void {
    for (const entry of this.listeners) {
      if (entry.event !== event) continue;
      if (layer !== undefined && entry.layer !== layer) continue;
      entry.handler(payload);
    }
  }

  isStyleLoaded(): boolean {
    return this.styleLoaded;
  }

  loaded(): boolean {
    return this.styleLoaded;
  }

  /**
   * Simulates the style finishing its load. The real map fires `load` for the
   * first style and `style.load` after every setStyle; the component installs
   * its sources on both.
   */
  completeStyleLoad(): void {
    const isFirst = !this.hasLoadedOnce;
    this.hasLoadedOnce = true;
    this.styleLoaded = true;
    this.emit(isFirst ? 'load' : 'style.load');
  }

  setStyle(style: unknown): void {
    this.setStyleCalls += 1;
    this.styles.push(style);
    this.styleLoaded = false;
    this.sources.clear();
    this.layers.length = 0;
  }

  /** Every source as it was added, for what a test needs beyond its data. */
  readonly sourceSpecs = new Map<string, Record<string, unknown>>();

  addSource(id: string, source: { data: unknown }): void {
    this.sourceSpecs.set(id, source as Record<string, unknown>);
    const entry = {
      data: source.data,
      setData: (data: unknown) => {
        entry.data = data;
      },
    };
    this.sources.set(id, entry);
  }

  /** Layers come from the applied style as well as from addLayer. */
  getLayer(id: string) {
    const added = this.layers.find((layer) => layer.id === id);
    if (added) return added;
    const style = this.styles[this.styles.length - 1] as
      | { layers?: Record<string, unknown>[] }
      | undefined;
    return style?.layers?.find((layer) => layer.id === id);
  }

  setLayoutProperty(id: string, name: string, value: unknown): void {
    if (name === 'visibility') this.layoutProperties[id] = value;
    else this.layoutProperties[`${id}.${name}`] = value;
  }

  /** The terrain last set, as the map video sets it. */
  terrain: unknown = undefined;
  setTerrain(terrain: unknown): this {
    this.terrain = terrain;
    return this;
  }

  readonly images = new Map<string, unknown>();
  hasImage(id: string): boolean {
    return this.images.has(id);
  }
  addImage(id: string, image: unknown): void {
    this.images.set(id, image);
  }
  removeImage(id: string): void {
    this.images.delete(id);
  }

  setPaintProperty(id: string, name: string, value: unknown): void {
    this.paintProperties[`${id}.${name}`] = value;
  }

  getSource(id: string) {
    return this.sources.get(id);
  }

  addLayer(layer: Record<string, unknown>): void {
    this.layers.push(layer);
  }

  fitBounds(...args: unknown[]): void {
    this.fitBoundsCalls.push(args);
  }

  easeTo(options: unknown): void {
    this.easeToCalls.push(options);
  }

  /** Every camera set with jumpTo, in order. */
  readonly jumps: Record<string, unknown>[] = [];

  jumpTo(options: Record<string, unknown>): this {
    this.jumps.push(options);
    this.view = { ...this.view, ...options };
    return this;
  }

  /** The camera as the reader left it: the last jump, or what a test moved it to. */
  view: Record<string, unknown> = {};
  /** The element MapLibre sets the cursor on. */
  readonly canvasContainer = document.createElement('div');
  getCanvasContainer(): HTMLElement {
    return this.canvasContainer;
  }
  getCenter() {
    const [lng, lat] = (this.view.center as [number, number] | undefined) ?? [0, 0];
    return { lng, lat };
  }
  getZoom(): number {
    return (this.view.zoom as number | undefined) ?? 0;
  }
  getPitch(): number {
    return (this.view.pitch as number | undefined) ?? 0;
  }
  getBearing(): number {
    return (this.view.bearing as number | undefined) ?? 0;
  }

  queryRenderedFeatures = vi.fn(() => [] as unknown[]);

  remove(): void {
    this.removed = true;
  }
}

export function resetMapLibreMock(): void {
  FakeMap.instances.length = 0;
}

export function latestMap(): FakeMap {
  const map = FakeMap.instances[FakeMap.instances.length - 1];
  if (!map) throw new Error('No map was created');
  return map;
}
