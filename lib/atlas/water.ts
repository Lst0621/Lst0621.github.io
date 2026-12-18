import type { Point, TerrainMap } from "../route_planner/map";
import { project } from "./geo";

export interface Water {
    type: "MultiPolygon";
    bbox: number[];
    coordinates: Point[][][];
}

// Preserve every ring, including islands and lakes inside those islands.
// All rings of the dissolved MultiPolygon are painted together with even-odd fill.
export function waterPaths(map: TerrainMap, water: Water) {
    if (water.type !== "MultiPolygon" || water.bbox.join() !== map.bounds?.join()) {
        throw new Error("Water data do not match the map.");
    }
    const [w, h] = map.size;
    let path = "", banks = "";
    for (const polygon of water.coordinates) {
        for (const ring of polygon) {
            const points = ring.map(p => project(map, p));
            const xy = points.map(([x, y]) => Math.round(x * 1000) / 1000 + "," + Math.round(y * 1000) / 1000);
            path += "M" + xy.join(" ") + "Z";
            // Never paint a beach along an artificial cut at the sheet boundary.
            let start = 0;
            for (let i = 1; i < points.length; i++) {
                const [x, y] = points[i];
                const [a, b] = points[i - 1];
                if ((x === a && (x === 0 || x === w)) || (y === b && (y === 0 || y === h))) {
                    if (i > start + 1) banks += "M" + xy.slice(start, i).join(" ");
                    start = i;
                }
            }
            if (points.length > start + 1) banks += "M" + xy.slice(start).join(" ");
        }
    }
    return { path, banks };
}

export async function loadWater(map: TerrainMap) {
    if (!map.water) return;
    const response = await fetch(map.water);
    if (!response.ok) throw new Error("Water data unavailable.");
    return waterPaths(map, await response.json());
}
