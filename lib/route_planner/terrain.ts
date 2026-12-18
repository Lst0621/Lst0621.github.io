import { layerVisible, Point, TerrainMap, terrainLayers } from "./map";

const svgNS = "http://www.w3.org/2000/svg";

export function draw(parent: SVGElement, tag: string, attrs: Record<string, string | number>, text?: string) {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
}

// Both viewers project the same terrain layers, independently of trails and labels.
export function mountTerrain(group: SVGGElement, map: TerrainMap, error: (message: string) => void) {
    group.replaceChildren();
    const tiles = terrainLayers(map).map(layer => {
        const [x, y] = layer.at ?? [0, 0];
        const [width, height] = layer.size ?? map.size;
        const image = draw(group, "image", {
            transform: `translate(${x},${y})`, width, height, preserveAspectRatio: "none", opacity: 0
        });
        // Blend just the interior edges. The outer coastline stays crisp to the map boundary.
        const fade = layer.feather;
        if (fade) {
            const gradient = (direction: string, start: number, size: number, limit: number) => {
                const from = start > 0 ? `transparent, black ${fade}px` : "black";
                const to = start + size < limit ? `black calc(100% - ${fade}px), transparent` : "black";
                return `linear-gradient(to ${direction}, ${from}, ${to})`;
            };
            image.style.maskImage = gradient("right", x, width, map.size[0]) + ", " +
                gradient("bottom", y, height, map.size[1]);
        }
        let ready = false;
        let visible = false;
        image.addEventListener("load", () => {
            ready = true;
            if (visible) image.setAttribute("opacity", "1");
        });
        image.addEventListener("error", () => {
            image.remove();
            if (!layer.minZoom) error("Map artwork failed to load.");
        });
        return (zoom: number, topLeft: Point, bottomRight: Point) => {
            // Keep loaded tiles in place when panning back across a seam.
            if (!image.hasAttribute("href")) {
                if (!layerVisible(layer, zoom, topLeft, bottomRight)) return;
                image.setAttribute("href", layer.src);
            }
            const show = zoom >= (layer.minZoom ?? 0);
            if (visible !== show && ready) image.setAttribute("opacity", show ? "1" : "0");
            visible = show;
        };
    });
    return (zoom: number, topLeft: Point, bottomRight: Point) => {
        for (const update of tiles) update(zoom, topLeft, bottomRight);
    };
}
