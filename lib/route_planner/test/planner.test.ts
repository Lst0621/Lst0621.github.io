import { readFileSync } from "node:fs";
import { Dataset, terrainLayers, layerVisible, length, Point } from "../map";
import { HikingRouter } from "../routing";
import {
    History, editPoint, emptyRoute, exampleRoute, readRoute, recalculate,
    removePoint, reorder, reverseRoute, summary
} from "../route";

// A second world with a winding road, a shorter two-edge detour and a separate island.
const valley: Dataset = {
    id: "valley", mapRevision: 1, networkRevision: 2, kmPerUnit: 2, size: [20, 20],
    nodes: {
        a: { at: [0, 0] }, b: { at: [10, 0] }, c: { at: [5, 0] },
        d: { at: [15, 2] }, e: { at: [15, 8] }
    },
    trails: [
        { from: "a", to: "b", via: [[0, 10], [10, 10]] },
        { from: "a", to: "c" }, { from: "c", to: "b" }, { from: "d", to: "e", oneWay: true }
    ],
    example: { name: "Valley walk", stops: ["a", "c", "b"] }
};
const router = new HikingRouter(valley);
const trip = exampleRoute(valley, router);
const walk = (start: Point, end: Point) => router.route(start, end, "trail").geometry;

test("weighted routing and partial edges preserve bends and orientation", () => {
    expect(walk([0, 0], [10, 0])).toEqual([[0, 0], [5, 0], [10, 0]]);
    expect(walk([3, 10], [0, 8])).toEqual([[3, 10], [0, 10], [0, 8]]);
    expect(walk([0, 2], [10, 1])).toEqual([[0, 2], [0, 0], [5, 0], [10, 0], [10, 1]]);
    expect(walk([3, 0], [4, 0])).toEqual([[3, 0], [4, 0]]);
    expect(length(walk([4, 0], [4, 0]))).toBe(0);
});

test("snap distance, one-way segments and disconnected components", () => {
    expect(router.resolve([6, 9], "trail", 1)).toEqual([6, 10]);
    expect(() => router.resolve([6, 9], "trail", 0.9)).toThrow();
    expect(walk([15, 4], [15, 6])).toEqual([[15, 4], [15, 6]]);
    expect(() => walk([15, 6], [15, 4])).toThrow("No connecting trail");
    expect(() => walk([0, 0], [15, 4])).toThrow("No connecting trail");
});

test("editing a stop or inserting a via point preserves unchanged legs and history", () => {
    const edits = new History(trip);
    const detour = editPoint(trip, router, [4, 9.9], 1, 1, "insert", "manual");
    edits.commit(detour);
    expect(detour.legs[2]).toBe(trip.legs[1]);
    expect(detour.legs[1].mode).toBe("trail");
    expect(summary(detour, valley).km).toBeGreaterThan(20);
    expect(removePoint(detour, router, 1)).toEqual(trip);
    expect(reorder(trip, router, 0, 2).waypoints).toEqual([[5, 0], [10, 0], [0, 0]]);
    expect(reverseRoute(trip, router).waypoints).toEqual([...trip.waypoints].reverse());
    edits.undo();
    expect(edits.current).toBe(trip);
    edits.redo();
    expect(edits.current).toBe(detour);
    expect(() => editPoint(trip, router, [15, 7], 1, 1, "move", "trail")).toThrow();
    expect(trip.waypoints[1]).toEqual([5, 0]);
    edits.undo();
    edits.commit(emptyRoute(valley));
    expect(edits.canRedo).toBe(false);
});

test("manual legs can resume on a nearby trail and keep their endpoint continuous", () => {
    const manual = editPoint(trip, router, [4, 9.9], 1, 3, "insert", "manual");
    const mixed = editPoint(manual, router, [7, 10], 1, 4, "insert", "trail");
    expect(mixed.legs[2].geometry).toEqual([[10, 0], [4, 10]]);
    expect(mixed.legs[3].geometry).toEqual([[4, 10], [7, 10]]);
    expect(() => editPoint(manual, router, [7, 10], 0.01, 4, "insert", "trail")).toThrow("off-trail");
    expect(readRoute(JSON.parse(JSON.stringify(mixed)), valley, router)).toEqual(mixed);
});

test("map-specific scale and walking budget determine estimates", () => {
    expect(summary(trip, valley)).toMatchObject({ km: 20, hours: 5, days: 1 });
    expect(summary({ ...trip, hoursPerDay: 2 }, valley).days).toBe(3);
    expect(summary(emptyRoute(valley), valley).days).toBe(0);
});

test("import rejects bad coordinates, discontinuities and incompatible versions", () => {
    for (const invalid of [
        { schemaVersion: 9 }, { mapRevision: 8 }, { mapId: "other" }, { activity: "other" }, { legs: [] },
        { paceKmPerHour: 0 }, { hoursPerDay: Infinity },
        { waypoints: [[NaN, 0], [5, 0], [10, 0]] },
        { waypoints: [[22, 0], [5, 0], [10, 0]] },
        { waypoints: [[0, 0], [6, 0], [10, 0]] }
    ]) {
        expect(() => readRoute({ ...trip, ...invalid }, valley, router)).toThrow();
    }
    const old = { ...trip, networkRevision: 1 };
    expect(readRoute(old, valley, router)).toEqual(old);
    expect(recalculate(old, valley, router, 1)).toEqual(trip);
});

const map = JSON.parse(readFileSync("../resource/route_maps/middle-earth/map.json", "utf8")) as Dataset;
const engine = new HikingRouter(map);
const hike = exampleRoute(map, engine);

test("illustrated terrain stays beneath the regional artwork at every zoom", () => {
    const layers = terrainLayers(map);
    const visible = (zoom: number, point: Point) => layers.filter(layer =>
        layerVisible(layer, zoom, point, point)).map(layer => layer.src);
    expect(visible(1, map.nodes.hobbiton.at)).toEqual(["middle-earth.webp", "eriador.webp"]);
    expect(visible(1.5, map.nodes["mount-doom"].at)).toEqual(["middle-earth.webp"]);
    expect(visible(3, map.nodes.hobbiton.at)).toEqual(["middle-earth.webp", "eriador.webp", "shire.webp"]);
    expect(visible(3, map.nodes["mount-doom"].at)).toEqual(["middle-earth.webp", "mordor.webp"]);
    for (const id of map.example.stops) {
        expect(visible(14, map.nodes[id].at).slice(-1)).toEqual([id + ".webp"]);
    }
    for (const { at } of Object.values(map.nodes)) {
        expect(visible(14, at).length).toBeGreaterThan(1);
    }
    for (const { src } of layers) {
        const art = readFileSync("../resource/route_maps/middle-earth/" + src);
        expect(art.toString("ascii", 8, 12)).toBe("WEBP");
    }
});

test("only request zoomed terrain when it intersects the viewport", () => {
    const tile = { src: "tile.svg", at: [5, 3] as Point, size: [8, 6] as Point, minZoom: 3 };
    expect(layerVisible(tile, 2, [0, 0], [20, 20])).toBe(false);
    expect(layerVisible(tile, 3, [0, 0], [5, 6])).toBe(false);
    expect(layerVisible(tile, 3, [0, 9], [10, 15])).toBe(false);
    expect(layerVisible(tile, 3, [12, 8], [18, 15])).toBe(true);
});

test("existing maps keep their original artwork and inset", () => {
    const layers = terrainLayers({ ...valley, artwork: "valley.webp", detail: { artwork: "west.svg", size: [5, 10] } });
    expect(layers).toEqual([
        { src: "valley.webp" }, { src: "west.svg", size: [5, 10], feather: 0.4 }
    ]);
});

test("the full trail reaches Mount Doom through Moria, the Anduin valley and Cirith Ungol", () => {
    const itinerary = ["hobbiton", "bree", "rivendell", "moria", "lorien", "argonath",
        "amon-hen", "emyn-muil", "marshes", "black-gate", "cirith-ungol", "mount-doom"];
    const path = hike.legs.flatMap(leg => leg.geometry);
    let next = 0;
    for (const [x, y] of path) {
        const at = map.nodes[itinerary[next]]?.at;
        if (at && x === at[0] && y === at[1]) next++;
    }
    expect(next).toBe(itinerary.length);
    expect(hike.legs.every(leg => leg.mode === "trail")).toBe(true);
    expect(hike.waypoints[hike.waypoints.length - 1]).toEqual(map.nodes["mount-doom"].at);
    expect(summary(reverseRoute(hike, engine), map).km).toBeCloseTo(summary(hike, map).km);
    expect(summary(hike, map).km).toBeGreaterThan(2000);
});

test("the full journey and an alternate path through Weathertop both reopen", () => {
    const alternate = editPoint(hike, engine, map.nodes.weathertop.at, 1, 2, "insert", "trail");
    expect(summary(alternate, map).km).toBeGreaterThan(summary(hike, map).km);
    for (const route of [hike, alternate]) {
        expect(readRoute(JSON.parse(JSON.stringify(route)), map, engine)).toEqual(route);
    }
});

test("an earlier Eriador route retains its geometry and can continue into Mordor", () => {
    const old = { ...hike, networkRevision: 1, waypoints: hike.waypoints.slice(0, 3), legs: hike.legs.slice(0, 2) };
    expect(old.waypoints).toEqual([[168, 696], [496, 576], [1317, 406]]);
    const saved = readRoute(JSON.parse(JSON.stringify(old)), map, engine);
    expect(summary(saved, map).km).toBeCloseTo(732.5, 1);
    const reopened = recalculate(saved, map, engine, 1);
    expect(reopened.legs).toEqual(old.legs);
    const extended = editPoint(reopened, engine, map.nodes["mount-doom"].at, 1, 3, "insert", "trail");
    const lastLeg = extended.legs[2].geometry;
    expect(lastLeg[lastLeg.length - 1]).toEqual(map.nodes["mount-doom"].at);
});
