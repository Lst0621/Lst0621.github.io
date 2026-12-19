export type Point = [number, number];

export interface Place {
    at: Point;
    name?: string;
    aliases?: string[];
    side?: "left" | "right" | "top" | "bottom";
    minor?: boolean;
}

export interface TerrainLayer {
    src: string;
    at?: Point;
    size?: Point;
    minZoom?: number; // Relative to fitting the entire map.
    feather?: number; // Width of the overlap to fade, in map units.
}

export interface TerrainMap {
    id: string;
    size: Point;
    bounds?: [number, number, number, number]; // WGS84 west, south, east, north
    water?: string; // GeoJSON MultiPolygon in the same coordinate system
    waterPreview?: string;
    maxZoom?: number;
    artwork?: string;
    detail?: { artwork: string; size: Point };
    layers?: TerrainLayer[];
    regions?: { name: string; at: Point; angle?: number; large?: boolean; water?: boolean; minor?: boolean }[];
    landmarks?: { name: string; coordinates: Point }[]; // WGS84 longitude, latitude
}

export interface Dataset extends TerrainMap {
    mapRevision: number;
    networkRevision: number;
    kmPerUnit: number;
    nodes: Record<string, Place>;
    trails: { from: string; to: string; via?: Point[]; oneWay?: boolean }[];
    example: { name: string; stops: string[] };
}

export interface MapEntry {
    id: string;
    name: string;
    lang?: string;
    path: string;
    terrainOnly?: boolean;
}

export function inBounds(point: unknown, map: TerrainMap): point is Point {
    return Array.isArray(point) && point.length === 2 &&
        point.every((value, i) => Number.isFinite(value) && value >= 0 && value <= map.size[i]);
}

export function distance(a: Point, b: Point): number {
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function length(points: Point[]): number {
    let total = 0;
    for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
    return total;
}

export function trailLines(map: Dataset): Point[][] {
    return map.trails.map(({ from, via = [], to }) => {
        const points = [map.nodes[from]?.at, ...via, map.nodes[to]?.at];
        if (!points.every(point => inBounds(point, map)) || !length(points)) {
            throw new Error(`Invalid trail from ${from} to ${to}.`);
        }
        return points;
    });
}

export function placeName(map: Dataset, point: Point): string {
    const place = Object.values(map.nodes).find(p => p.name && distance(p.at, point) < 0.001);
    return place?.name ?? "Custom point";
}

const registry = "/resource/route_maps/index.json";

export function terrainLayers(map: TerrainMap): TerrainLayer[] {
    if (map.layers?.length) return map.layers;
    // The original format had a single illustration and an optional northwest inset.
    const layers: TerrainLayer[] = [];
    if (map.artwork) layers.push({ src: map.artwork });
    if (map.detail) layers.push({ src: map.detail.artwork, size: map.detail.size, feather: Math.min(...map.detail.size) * .08 });
    return layers;
}

export function layerVisible(layer: TerrainLayer, zoom: number, [left, top]: Point, [right, bottom]: Point) {
    if (layer.minZoom && zoom < layer.minZoom) return false;
    if (!layer.size) return true;
    const [x, y] = layer.at ?? [0, 0];
    return x < right && y < bottom && x + layer.size[0] > left && y + layer.size[1] > top;
}

async function readResource(url: string): Promise<unknown> {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Map data unavailable. Reload to try again.");
    return response.json();
}

export async function listTerrainMaps(): Promise<MapEntry[]> {
    return await readResource(registry) as MapEntry[];
}

export async function listMaps(): Promise<MapEntry[]> {
    return (await listTerrainMaps()).filter(entry => !entry.terrainOnly);
}

export async function loadTerrain(entry: MapEntry): Promise<TerrainMap> {
    const url = new URL(entry.path, new URL(registry, location.href));
    const map = await readResource(url.href) as TerrainMap;
    if (map.id !== entry.id || !Array.isArray(map.size) || map.size.length !== 2 ||
        !map.size.every(n => Number.isFinite(n) && n > 0)) {
        throw new Error("Check the map ID and bounds.");
    }
    map.layers = terrainLayers(map);
    if (!map.layers.length) throw new Error("Map artwork unavailable.");
    for (const layer of map.layers) layer.src = new URL(layer.src, url).href;
    if (map.water) map.water = new URL(map.water, url).href;
    if (map.waterPreview) map.waterPreview = new URL(map.waterPreview, url).href;
    return map;
}

export async function loadDataset(entry: MapEntry): Promise<Dataset> {
    const map = await loadTerrain(entry) as Dataset;
    if (!(map.kmPerUnit > 0) || !map.nodes || !Object.values(map.nodes).every(node => inBounds(node.at, map))) {
        throw new Error("Check the map bounds and scale.");
    }
    return map;
}
