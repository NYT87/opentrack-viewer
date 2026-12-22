import { computeStreams, type Activity } from '../domain/activity';
import { withDerivedStats } from '../domain/stats';
import { TERRAIN_TILES } from '../mapVideo/style';

const SIZE = 256;
/** Zoom 13 is about 12 m a pixel at 50° north, as fine as most of the dataset. */
const FINEST_ZOOM = 13;
/** A longer track is read from coarser tiles, rather than asking for more than this. */
const MAX_TILES = 100;
const TIMEOUT_MS = 20_000;

/** A Terrarium tile's pixels, RGBA. */
type LoadTile = (url: string, signal: AbortSignal) => Promise<Uint8ClampedArray>;

const loadTile: LoadTile = async (url, signal) => {
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error(`Terrain tile ${response.status}`);
  // As stored: a colour profile or alpha applied to the pixels would change the heights in them.
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  image.close();
  return context.getImageData(0, 0, SIZE, SIZE).data;
};

/** A place in pixels of the whole world at `zoom` (Web Mercator). */
function worldPixel(lat: number, lon: number, zoom: number): [number, number] {
  const world = SIZE * 2 ** zoom;
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [(((lon + 180) / 360) * world) % world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world];
}

const tileOf = ([x, y]: [number, number]) => `${Math.floor(x / SIZE)}/${Math.floor(y / SIZE)}`;

/** Ground height, in metres, at each place, from the open terrain tiles the map video's 3D terrain uses. */
export async function lookUpElevations(
  places: readonly { lat: number; lon: number }[],
  signal: AbortSignal,
  load: LoadTile = loadTile,
): Promise<number[]> {
  let zoom = FINEST_ZOOM;
  let pixels = places.map((p) => worldPixel(p.lat, p.lon, zoom));
  while (new Set(pixels.map(tileOf)).size > MAX_TILES) {
    zoom -= 1;
    pixels = places.map((p) => worldPixel(p.lat, p.lon, zoom));
  }
  const tiles = new Map(
    await Promise.all(
      [...new Set(pixels.map(tileOf))].map(async (tile) => {
        const [x, y] = tile.split('/');
        return [tile, await load(TERRAIN_TILES.replace('{z}', String(zoom)).replace('{x}', x!).replace('{y}', y!), signal)] as const;
      }),
    ),
  );
  return pixels.map((pixel) => {
    const data = tiles.get(tileOf(pixel))!;
    // Between the four pixel centres around the place; held inside the tile, half a pixel off at its edge.
    const axis = (value: number) => Math.max(0, Math.min(SIZE - 1, (value % SIZE) - 0.5));
    const [x, y] = [axis(pixel[0]), axis(pixel[1])];
    const [x0, y0] = [Math.min(SIZE - 2, Math.floor(x)), Math.min(SIZE - 2, Math.floor(y))];
    const height = (px: number, py: number) => {
      const i = (py * SIZE + px) * 4;
      return data[i]! * 256 + data[i + 1]! + data[i + 2]! / 256 - 32768;
    };
    const [fx, fy] = [x - x0, y - y0];
    const top = height(x0, y0) * (1 - fx) + height(x0 + 1, y0) * fx;
    const bottom = height(x0, y0 + 1) * (1 - fx) + height(x0 + 1, y0 + 1) * fx;
    return Math.round((top * (1 - fy) + bottom * fy) * 10) / 10;
  });
}

/** The activity with a height looked up for each point that has none; those it has are kept. */
export async function fillElevations(activity: Activity, signal: AbortSignal, load?: LoadTile): Promise<Activity> {
  const missing = activity.points.filter((p) => p.elevationMeters === undefined && p.lat !== undefined && p.lon !== undefined);
  const heights = await lookUpElevations(
    missing.map((p) => ({ lat: p.lat!, lon: p.lon! })),
    AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    load,
  );
  const byPoint = new Map(missing.map((point, i) => [point, heights[i]!]));
  const points = activity.points.map((p) => (byPoint.has(p) ? { ...p, elevationMeters: byPoint.get(p)! } : p));
  return withDerivedStats({ ...activity, points, streams: computeStreams(points) });
}
