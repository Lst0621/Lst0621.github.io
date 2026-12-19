import { readFileSync } from "node:fs";
import type { Point, TerrainMap } from "../../route_planner/map";
import { clipTracks, parseGpx, project, unproject } from "../geo";

const map: TerrainMap = { id: "sheet", size: [100, 200], bounds: [10, 20, 20, 30] };

test("Hangzhou covers tracks through the western hills and south to Yunqi without clipping", () => {
    const city: TerrainMap = JSON.parse(readFileSync("../resource/route_maps/hangzhou/map.json", "utf8"));
    const trail: Point = [120.0829472, 30.1916028];
    const town: Point = [120.07883, 30.13056];
    const track: Point[] = [[119.94, 30.22], trail, town];
    expect(clipTracks(city, [track])).toEqual([track.map(p => project(city, p))]);
});

test("the northwest corner is the origin and both coordinates vary linearly", () => {
    expect(project(map, [10, 30])).toEqual([0, 0]);
    expect(project(map, [20, 20])).toEqual([100, 200]);
    expect(project(map, [12, 21])).toEqual([20, 180]);
    expect(project(map, [9, 32])).toEqual([-10, -40]);
    expect(unproject(map, [20, 180])).toEqual([12, 21]);
});

test("the projection is invertible across an entire real-world sheet", () => {
    const bay: TerrainMap = { id: "bay", size: [1448, 1086], bounds: [-122.84, 37.11, -121.36, 37.99] };
    for (let i = 0; i <= 10; i++) {
        for (let j = 0; j <= 10; j++) {
            const pixel: Point = [i * bay.size[0] / 10, j * bay.size[1] / 10];
            const [x, y] = project(bay, unproject(bay, pixel));
            expect(x).toBeCloseTo(pixel[0], 9);
            expect(y).toBeCloseTo(pixel[1], 9);
        }
    }
});

test("sparse tracks can cross the sheet without any sampled point inside", () => {
    expect(clipTracks(map, [
        [[5, 25], [25, 25]],
        [[15, 35], [15, 15]],
        [[25, 30], [5, 20]]
    ])).toEqual([
        [[0, 100], [100, 100]],
        [[50, 0], [50, 200]],
        [[100, 50], [0, 150]]
    ]);
});

test("an off-map excursion and a recording break each start a separate path", () => {
    expect(clipTracks(map, [
        [[12, 21], [15, 24], [15, 24], [25, 24], [25, 26], [15, 26]],
        [[15, 26], [13, 26]]
    ])).toEqual([
        [[20, 180], [50, 120], [100, 120]],
        [[100, 80], [50, 80]],
        [[50, 80], [30, 80]]
    ]);
});

test("only positive-length intersections count, including travel along an edge", () => {
    expect(clipTracks(map, [
        [[0, 25], [8, 25]],
        [[5, 25], [15, 35]],
        [[15, 25], [15, 25]],
        [[15, 24]],
        []
    ])).toEqual([]);
    expect(clipTracks(map, [[[5, 20], [25, 20]]])).toEqual([[[0, 200], [100, 200]]]);
});

test("crossing the dateline never draws a shortcut through an unrelated city", () => {
    const crossing: Point[][] = [[[170, 25], [-170, 25]]];
    expect(clipTracks(map, crossing)).toEqual([]);
    const world: TerrainMap = { id: "world", size: [360, 180], bounds: [-180, -90, 180, 90] };
    expect(clipTracks(world, crossing)).toEqual([[[350, 65], [360, 65]], [[0, 65], [10, 65]]]);
});

test("invalid coordinates and unavailable projections fail before the overlap check", () => {
    expect(() => clipTracks({ ...map, bounds: undefined }, [])).toThrow("no geographic coordinates");
    expect(() => project({ ...map, bounds: [10, 20, 10, 30] }, [10, 20])).toThrow("bounds");
    expect(() => project(map, [0, NaN])).toThrow("GPS");
    expect(() => clipTracks(map, [[[12, 20], [181, 21]]])).toThrow("GPS");
    expect(() => parseGpx("<!DOCTYPE gpx><gpx/>")).toThrow("DOCTYPE");
});
