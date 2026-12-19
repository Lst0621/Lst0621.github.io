import { distance, listTerrainMaps, loadTerrain, MapEntry, Point, TerrainMap, terrainLayers } from "../route_planner/map";
import { draw, mountTerrain } from "../route_planner/terrain";
import { loadWater } from "../atlas/water";
import { trackOverlay } from "../atlas/overlay";
import { project } from "../atlas/geo";

const svg = document.querySelector<SVGSVGElement>("#map")!;
const terrain = svg.querySelector<SVGGElement>("#terrain")!;
const sheet = svg.querySelector<SVGGElement>("#sheet")!;
const regions = svg.querySelector<SVGGElement>("#regions")!;
const surface = document.querySelector("main")!;
const names = document.querySelector<HTMLInputElement>("#names")!;
const status = document.getElementById("status")!;
const magnification = document.getElementById("magnification")!;
const byId = (id: string) => document.getElementById(id) as HTMLButtonElement;

function notice(message: string) {
    status.hidden = !message;
    status.textContent = message;
}

let current: TerrainMap | undefined;
let updateTerrain: ReturnType<typeof mountTerrain>;
let center: Point;
let zoom = 1;
let scale = 1;
let labelScale = 0;
let showMinor = false;
const pointers = new Map<number, Point>();

function position([x, y]: Point): Point {
    return [center[0] + (x - svg.clientWidth / 2) / scale,
        center[1] + (y - svg.clientHeight / 2) / scale];
}

type LabelBox = { left: number; top: number; right: number; bottom: number };

function labelBox(x: number, y: number, width: number, height: number, padding = 0): LabelBox {
    return { left: x - width / 2 - padding, top: y - height / 2 - padding,
        right: x + width / 2 + padding, bottom: y + height / 2 + padding };
}

function layoutLandmarks(map: TerrainMap, width: number, height: number, occupied: LabelBox[]) {
    if (!map.bounds || !map.landmarks?.length) return;
    const points = map.landmarks.map(landmark => {
        const [x, y] = project(map, landmark.coordinates).map(value => value * scale);
        return { name: landmark.name, x, y };
    }).filter(({ x, y }) => x >= 0 && x <= width && y >= 0 && y <= height);
    const radius = width < 540 ? 3 : 4;
    for (const { name, x, y } of points) {
        const marker = draw(regions, "circle", { cx: x, cy: y, r: radius, class: "landmark-dot" });
        draw(marker, "title", {}, name);
        occupied.push(labelBox(x, y, 2 * radius, 2 * radius, 2));
    }
    const labels = points.map(point => ({
        ...point, node: draw(regions, "text", { class: "landmark-label" }, point.name)
    }));
    const bounds = labels.map(({ node }) => node.getBoundingClientRect());
    labels.forEach(({ x, y, node }, i) => {
        const { width: w, height: h } = bounds[i];
        const dx = w / 2 + radius + 5, dy = h / 2 + radius + 5;
        const candidates = [[x, y - dy], [x, y + dy], [x + dx, y], [x - dx, y],
            [x - dx - 8, y - dy], [x - dx - 8, y + dy],
            [x + dx + 8, y - dy], [x + dx + 8, y + dy]];
        const available = candidates.find(([cx, cy]) => {
            const box = labelBox(cx, cy, w, h, 2);
            return box.left >= 0 && box.right <= width && box.top >= 0 && box.bottom <= height &&
                occupied.every(other => box.right <= other.left || box.left >= other.right ||
                    box.bottom <= other.top || box.top >= other.bottom);
        });
        if (!available) {
            node.remove();
            return;
        }
        const [cx, cy] = available;
        node.setAttribute("transform", `translate(${cx},${cy})`);
        occupied.push(labelBox(cx, cy, w, h, 2));
    });
}

function layoutLabels(map: TerrainMap) {
    const width = map.size[0] * scale, height = map.size[1] * scale;
    const minor = zoom >= 1.8 && width >= 950;
    if (labelScale === scale && showMinor === minor) return;
    labelScale = scale;
    showMinor = minor;
    regions.replaceChildren();
    regions.classList.toggle("compact", width < 760);
    const fontScale = Math.min(1, Math.max(.72, width / 1110));
    const labels = [];
    for (const label of map.regions ?? []) {
        if (label.minor && !minor) continue;
        if (width < 540 && label.name.length > 15) continue;
        const kind = label.large ? "large" : label.minor ? "minor" : "";
        const rotation = `rotate(${label.angle ?? 0}) scale(${fontScale})`;
        const node = draw(regions, "text", {
            transform: rotation, class: kind + (label.water ? " water" : "")
        }, label.name);
        labels.push({ node, rotation, at: label.at });
    }
    // Measure rotated text in one pass. Keep it on the paper even on small screens.
    const bounds = labels.map(({ node }) => node.getBoundingClientRect());
    const clamp = (n: number, size: number, span: number) =>
        Math.max(span / 2 + 4, Math.min(n * scale, size - span / 2 - 4));
    const occupied: LabelBox[] = [];
    labels.forEach(({ node, rotation, at }, i) => {
        const x = clamp(at[0], width, bounds[i].width);
        const y = clamp(at[1], height, bounds[i].height);
        node.setAttribute("transform", `translate(${x},${y}) ${rotation}`);
        occupied.push(labelBox(x, y, bounds[i].width, bounds[i].height, 3));
    });
    layoutLandmarks(map, width, height, occupied);
}

function view() {
    const width = svg.clientWidth, height = svg.clientHeight;
    if (!current || !width || !height) return;
    const [w, h] = current.size;
    scale = zoom * Math.min(width / w, height / h);
    tracks.setScale(scale);
    const bound = (value: number, size: number, viewport: number) => {
        const margin = Math.min(size, viewport / scale) / 2;
        return Math.max(margin, Math.min(value, size - margin));
    };
    center = [bound(center[0], w, width), bound(center[1], h, height)];
    const [x, y] = position([0, 0]);
    sheet.setAttribute("transform", `scale(${scale}) translate(${-x} ${-y})`);
    updateTerrain(zoom, [x, y], position([width, height]));
    byId("zoom-in").disabled = zoom >= (current.maxZoom ?? 14);
    byId("zoom-out").disabled = byId("fit").disabled = zoom === 1;

    // On tall screens use the paper margins for the title and controls.
    const margin = (height - h * scale) / 2;
    surface.classList.toggle("matted", margin >= 58);
    surface.style.setProperty("--mat", margin / 2 + "px");
    magnification.textContent = Math.round(zoom * 100) + "%";
    regions.style.display = names.checked ? "" : "none";
    if (names.checked) {
        layoutLabels(current);
        regions.setAttribute("transform", `translate(${-x * scale},${-y * scale})`);
    }
}

function fit() {
    if (!current) return;
    zoom = 1;
    center = [current.size[0] / 2, current.size[1] / 2];
    view();
}

const tracks = trackOverlay(lines => {
    if (!current || !lines.length) return;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const line of lines) {
        for (const [x, y] of line) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    const target = Math.min(svg.clientWidth / (right - left), svg.clientHeight / (bottom - top));
    center = [(left + right) / 2, (top + bottom) / 2];
    zoom = Math.max(1, Math.min(current.maxZoom ?? 14, target * .75 / (scale / zoom)));
    view();
});

// The full water fill stays visible while moving. Delay the expensive pen strokes.
let inkTimer: number;
function deferInk() {
    if (!current?.water) return;
    sheet.classList.add("moving");
    window.clearTimeout(inkTimer);
    inkTimer = window.setTimeout(() => sheet.classList.remove("moving"), 120);
}

// Keep the point under the cursor or midway between two fingers stationary while zooming.
function move(factor: number, to: Point = [svg.clientWidth / 2, svg.clientHeight / 2], from = to) {
    if (!current) return;
    deferInk();
    const next = Math.max(1, Math.min(zoom * factor, current.maxZoom ?? 14));
    const [x, y] = position(from);
    const nextScale = scale * next / zoom;
    center = [x - (to[0] - svg.clientWidth / 2) / nextScale,
        y - (to[1] - svg.clientHeight / 2) / nextScale];
    zoom = next;
    view();
}

function pointer(event: MouseEvent): Point {
    const rect = svg.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
}

function gesture() {
    const [a, b] = pointers.values();
    const at: Point = b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
    return { at, span: b ? Math.max(1, distance(a, b)) : 1 };
}

svg.onpointerdown = event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    svg.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, pointer(event));
};
svg.onpointermove = event => {
    if (!pointers.has(event.pointerId)) return;
    const before = gesture();
    pointers.set(event.pointerId, pointer(event));
    const after = gesture();
    move(after.span / before.span, after.at, before.at);
};
svg.onpointerup = svg.onpointercancel = svg.onlostpointercapture = event => {
    pointers.delete(event.pointerId);
};
svg.onwheel = event => {
    event.preventDefault();
    move(Math.exp(-event.deltaY * (event.deltaMode ? .04 : .002)), pointer(event));
};
svg.ondblclick = event => move(2, pointer(event));
svg.onkeydown = event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
        case "+": case "=": move(1.5); break;
        case "-": move(1 / 1.5); break;
        case "0": fit(); break;
        case "ArrowLeft": move(1, [80, 0], [0, 0]); break;
        case "ArrowRight": move(1, [0, 0], [80, 0]); break;
        case "ArrowUp": move(1, [0, 80], [0, 0]); break;
        case "ArrowDown": move(1, [0, 0], [0, 80]); break;
        default: return;
    }
    event.preventDefault();
};

byId("zoom-in").onclick = () => move(1.5);
byId("zoom-out").onclick = () => move(1 / 1.5);
byId("fit").onclick = fit;
names.onchange = view;
byId("about").onclick = () => document.querySelector<HTMLDialogElement>("#about-atlas")!.showModal();
const expand = byId("expand");
let expandedFromFit = false;
expand.onclick = () => {
    const active = document.body.classList.toggle("expanded");
    expand.setAttribute("aria-pressed", String(active));
    expand.title = active ? "Restore map picker" : "Expand map";
    if (!current) return;
    if (active) {
        expandedFromFit = zoom === 1;
        const [w, h] = current.size;
        const ratio = (svg.clientWidth / w) / (svg.clientHeight / h);
        if (expandedFromFit) zoom = Math.min(current.maxZoom ?? 14, Math.max(ratio, 1 / ratio));
    } else if (expandedFromFit) {
        zoom = 1;
    }
    view();
};
window.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.body.classList.contains("expanded") && !document.querySelector("dialog[open]")) expand.click();
});
new ResizeObserver(view).observe(svg);

function preview(entry: MapEntry) {
    const link = document.createElement("a");
    link.href = "#" + entry.id;
    link.lang = entry.lang ?? "en";
    const thumbnail = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    thumbnail.setAttribute("aria-hidden", "true");
    thumbnail.setAttribute("preserveAspectRatio", "xMidYMid slice");
    link.append(thumbnail, entry.name);
    document.getElementById("maps")!.append(link);
    // Read the thumbnail from the same layer as the full view. One missing map
    // must leave the others usable.
    const metadata = loadTerrain(entry).then(map => {
        const [width, height] = map.size;
        thumbnail.setAttribute("viewBox", `0 0 ${width} ${height}`);
        draw(thumbnail, "image", { width, height, href: terrainLayers(map)[0].src });
        if (map.waterPreview) draw(thumbnail, "image", { width, height, href: map.waterPreview });
        return map;
    }).catch(() => null);
    let painted: ReturnType<typeof loadWater> | undefined;
    async function data() {
        const map = await metadata;
        if (!map) return null;
        try {
            painted ??= loadWater(map);
            return { map, water: await painted };
        } catch {
            painted = undefined;
            return null;
        }
    }
    return { entry, link, data };
}

async function start() {
    const maps = (await listTerrainMaps()).map(preview);
    if (!maps.length) throw new Error("No maps available.");
    let latest = 0;
    async function show() {
        const request = ++latest;
        const selected = maps.find(item => item.entry.id === location.hash.slice(1)) ?? maps[0];
        for (const item of maps) item.link.removeAttribute("aria-current");
        selected.link.setAttribute("aria-current", "page");
        const lang = selected.entry.lang ?? "en";
        const chinese = lang.startsWith("zh");
        document.title = selected.entry.name + " · Atlas";
        svg.setAttribute("lang", lang);
        svg.setAttribute("aria-label", selected.entry.name + (chinese ? "地形图" : " terrain"));
        const sheetName = document.getElementById("sheet-name")!;
        sheetName.lang = lang;
        sheetName.textContent = selected.entry.name;
        const north = document.querySelector("#compass text")!;
        north.setAttribute("lang", lang);
        north.textContent = chinese ? "北" : "N";
        notice("Loading " + selected.entry.name + "…");
        const data = await selected.data();
        if (request !== latest) return;
        document.querySelector<HTMLElement>(".credits")!.hidden = !data?.water;
        document.getElementById("lakes")!.setAttribute("d", data?.water?.path ?? "");
        document.getElementById("banks")!.setAttribute("d", data?.water?.banks ?? "");
        tracks.setMap(data?.map, selected.entry.name);
        if (!data) {
            current = undefined;
            terrain.replaceChildren();
            regions.replaceChildren();
            notice("Map unavailable. Choose another map or reload.");
            return;
        }
        const { map } = data;
        current = map;
        labelScale = 0;
        regions.replaceChildren();
        pointers.clear();
        updateTerrain = mountTerrain(terrain, map, message => {
            if (request === latest) notice(message);
        });
        fit();
        notice("");
    }
    window.addEventListener("hashchange", show);
    await show();
}

start().catch(error => notice(error.message));
