import { readFileSync } from "node:fs";
import type { Point, TerrainMap } from "../../route_planner/map";
import { project, unproject } from "../geo";
import { Water, waterPaths } from "../water";

function contains(water: Water, [x, y]: Point) {
    let inside = false;
    for (const polygon of water.coordinates) {
        for (const ring of polygon) {
            for (let i = 1; i < ring.length; i++) {
                const [a, b] = ring[i - 1], [c, d] = ring[i];
                if ((b > y) !== (d > y) && x < a + (c - a) * (y - b) / (d - b)) inside = !inside;
            }
        }
    }
    return inside;
}

const locations: [string, Point, Point][] = [
    ["hangzhou", [120.143038, 30.245756], [120.138831, 30.254438]], // West Lake and Gushan
    ["nanjing", [118.794366, 32.076538], [118.786128, 32.074031]], // Xuanwu Lake and island
    ["bay-area", [-122.48, 37.82], [-122.369225, 37.819963]] // Golden Gate and Treasure Island
];

test.each(locations)("%s uses the same grid for the GPS trace, water and islands", (city, lake, island) => {
    const read = (name: string) => JSON.parse(readFileSync("../resource/route_maps/" + city + "/" + name, "utf8"));
    const map: TerrainMap = read("map.json");
    const water: Water = read(map.water!);
    expect(water.bbox).toEqual(map.bounds);
    expect(contains(water, lake)).toBe(true);
    expect(contains(water, island)).toBe(false);
    const vertex = water.coordinates[0][0][0];
    const [x, y] = project(map, vertex);
    const { path } = waterPaths(map, water);
    expect(path.startsWith("M" + Math.round(x * 1000) / 1000 + "," + Math.round(y * 1000) / 1000 + " ")).toBe(true);
    expect(path.match(/M/g)?.length).toEqual(water.coordinates.flat().length);
    const [lon, lat] = unproject(map, [x, y]);
    expect(lon).toBeCloseTo(vertex[0], 9);
    expect(lat).toBeCloseTo(vertex[1], 9);
});

test("the cut edges of the map don't get a fictitious shoreline", () => {
    const map: TerrainMap = { id: "test", bounds: [0, 0, 1, 1], size: [100, 100] };
    const water: Water = {
        type: "MultiPolygon", bbox: map.bounds!,
        coordinates: [[[[0, 1], [1, 1], [1, 0], [0, 1]]]]
    };
    expect(waterPaths(map, water).banks).toBe("M100,100 0,0");
    expect(() => waterPaths(map, { ...water, bbox: [0, 0, 2, 1] })).toThrow(/do not match/);
});
