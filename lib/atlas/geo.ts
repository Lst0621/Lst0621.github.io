import type { Point, TerrainMap } from "../route_planner/map";

function bounds(map: TerrainMap) {
    if (!map.bounds) throw new Error("This map has no geographic coordinates.");
    const [west, south, east, north] = map.bounds;
    if (!(west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90) ||
        !map.bounds.every(Number.isFinite) || !map.size.every(n => Number.isFinite(n) && n > 0)) {
        throw new Error("Invalid geographic map bounds.");
    }
    return map.bounds;
}

function checkPosition([lon, lat]: Point) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
        throw new Error("Invalid GPS coordinates.");
    }
}

// The illustrations and shoreline geometry use the same north-up, linear WGS84 grid.
// Leave off-sheet positions outside the rectangle so crossings can be clipped exactly.
export function project(map: TerrainMap, point: Point): Point {
    const [west, south, east, north] = bounds(map);
    checkPosition(point);
    return [(point[0] - west) / (east - west) * map.size[0], (north - point[1]) / (north - south) * map.size[1]];
}

export function unproject(map: TerrainMap, [x, y]: Point): Point {
    const [west, south, east, north] = bounds(map);
    return [west + x / map.size[0] * (east - west), north - y / map.size[1] * (north - south)];
}

// Liang–Barsky clipping. Intersect the allowed parameter intervals of both axes,
// including segments whose two endpoints are outside the map.
export function clipTracks(map: TerrainMap, tracks: Point[][]): Point[][] {
    const box = bounds(map);
    const result: Point[][] = [];
    let run: Point[] | undefined;

    function append(a: Point, b: Point) {
        if (a[0] === b[0] && a[1] === b[1]) return;
        let enter = 0, exit = 1;
        for (let i = 0; i < 2; i++) {
            const delta = b[i] - a[i];
            if (delta === 0) {
                if (a[i] < box[i] || a[i] > box[i + 2]) {
                    run = undefined;
                    return;
                }
                continue;
            }
            const t1 = (box[i] - a[i]) / delta, t2 = (box[i + 2] - a[i]) / delta;
            enter = Math.max(enter, Math.min(t1, t2));
            exit = Math.min(exit, Math.max(t1, t2));
        }
        if (enter >= exit) {
            run = undefined;
            return;
        }
        // Clamp roundoff at the cut points, never the original samples.
        const at = (i: number, t: number) =>
            Math.max(box[i], Math.min(box[i + 2], a[i] + t * (b[i] - a[i])));
        if (!run) {
            run = [project(map, enter === 0 ? a : [at(0, enter), at(1, enter)])];
            result.push(run);
        }
        run.push(project(map, exit === 1 ? b : [at(0, exit), at(1, exit)]));
        if (exit < 1) run = undefined;
    }

    for (const track of tracks) {
        run = undefined;
        track.forEach(checkPosition);
        for (let i = 1; i < track.length; i++) {
            const a = track[i - 1], b = track[i];
            if (Math.abs(a[0] - b[0]) <= 180) {
                append(a, b);
            } else {
                // Follow the short arc across the antimeridian. Clip the two
                // representations independently so no line spans the whole world.
                const turn = a[0] > b[0] ? 360 : -360;
                append(a, [b[0] + turn, b[1]]);
                run = undefined;
                append([a[0] - turn, a[1]], b);
            }
        }
    }
    return result;
}

export function parseGpx(xml: string): Point[][] {
    if (/<!DOCTYPE/i.test(xml)) throw new Error("GPX files with a DOCTYPE are unsupported.");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const root = doc.documentElement;
    if (root.localName !== "gpx" || doc.getElementsByTagNameNS("*", "parsererror").length) {
        throw new Error("Choose a valid GPX file.");
    }
    const children = (parent: Element, name: string) => Array.from(parent.children).filter(
        el => el.localName === name && el.namespaceURI === root.namespaceURI
    );
    const tracks: Point[][] = [];
    function segment(parent: Element, name: string) {
        const points = children(parent, name).map(el => {
            const coord = (key: string) => Number(el.getAttribute(key)?.trim() || NaN);
            const point: Point = [coord("lon"), coord("lat")];
            checkPosition(point);
            return point;
        });
        if (points.length > 1) tracks.push(points);
    }
    for (const track of children(root, "trk")) {
        for (const part of children(track, "trkseg")) segment(part, "trkpt");
    }
    for (const route of children(root, "rte")) segment(route, "rtept");
    if (!tracks.length) throw new Error("The GPX file has no track or route with at least two points.");
    return tracks;
}
