import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { inBounds, MapEntry, TerrainMap, terrainLayers } from "../map";

const root = "../resource/route_maps";
const entries: MapEntry[] = JSON.parse(readFileSync(resolve(root, "index.json"), "utf8"));

test("the atlas and planner share Middle-earth, with three additional landscapes in the atlas", () => {
    expect(entries.filter(entry => entry.id === "middle-earth")).toEqual([
        { id: "middle-earth", name: "Middle-earth", path: "middle-earth/map.json" }
    ]);
    expect(entries.filter(entry => entry.terrainOnly).map(entry => entry.id)).toEqual(
        expect.arrayContaining(["nanjing", "hangzhou", "bay-area"])
    );
    expect(new Set(entries.map(entry => entry.id)).size).toBe(entries.length);
});

test.each(entries)("$name has a complete base layer and valid artwork and label positions", entry => {
    const path = resolve(root, entry.path);
    const map: TerrainMap = JSON.parse(readFileSync(path, "utf8"));
    expect(map.id).toBe(entry.id);
    const layers = terrainLayers(map);
    expect(layers.length).toBeGreaterThan(0);
    expect(layers[0].minZoom ?? 1).toBeLessThanOrEqual(1);
    expect(layers[0].size ?? map.size).toEqual(map.size);
    for (const layer of layers) {
        const [x, y] = layer.at ?? [0, 0];
        const [w, h] = layer.size ?? map.size;
        expect(existsSync(resolve(dirname(path), layer.src))).toBe(true);
        expect(inBounds([x, y], map) && inBounds([x + w, y + h], map)).toBe(true);
        expect(layer.minZoom ?? 1).toBeLessThanOrEqual(map.maxZoom ?? 14);
    }
    for (const label of map.regions ?? []) expect(inBounds(label.at, map)).toBe(true);
});

test.each(entries.filter(entry => ["nanjing", "hangzhou"].includes(entry.id)))("$id uses Chinese geographical labels", entry => {
    const map: TerrainMap = JSON.parse(readFileSync(resolve(root, entry.path), "utf8"));
    expect(entry.lang).toBe("zh-CN");
    const names = [entry.name, ...(map.regions ?? []).map(label => label.name), ...(map.landmarks ?? []).map(label => label.name)];
    for (const name of names) expect(name).toMatch(/^\p{Script=Han}+$/u);
});
