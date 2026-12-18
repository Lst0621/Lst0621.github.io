import { Dataset, Point, Place, terrainLayers, layerVisible, distance, placeName } from "./map";
import { Route } from "./route";
import { Leg } from "./routing";

type Edit = { action: "move" | "insert"; index: number };
interface Callbacks {
    preview(edit: Edit, point: Point): Route;
    commit(route: Route): void;
    error(message: string): void;
}
interface Drag {
    origin: Point;
    center: Point;
    edit?: Edit;
    moved: boolean;
    place?: Point;
}

const svgNS = "http://www.w3.org/2000/svg";

function draw(parent: SVGElement, tag: string, attrs: Record<string, string | number>, text?: string) {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    parent.append(node);
    return node;
}

function line(parent: SVGElement, points: Point[], style: string) {
    return draw(parent, "polyline", {
        class: style, points: points.join(" "), "vector-effect": "non-scaling-stroke"
    });
}

export class Atlas {
    private svg = document.querySelector<SVGSVGElement>("#map")!;
    private terrain = this.svg.querySelector<SVGGElement>("#terrain")!;
    private updateTerrain: () => void;
    private regions = this.svg.querySelector<SVGGElement>("#regions")!;
    private trails = this.svg.querySelector<SVGGElement>("#trails")!;
    private path = this.svg.querySelector<SVGGElement>("#path")!;
    private places = this.svg.querySelector<SVGGElement>("#places")!;
    private markers = this.svg.querySelector<SVGGElement>("#markers")!;
    private width = 0;
    private height = 0;
    private scale = 1;
    private center: Point = [0, 0];
    private fitted = true;
    private route: Route;
    private pointers = new Map<number, Point>();
    private drag?: Drag;
    private pinch?: { separation: number; scale: number; anchor: Point };

    constructor(private map: Dataset, lines: Point[][], initial: Route, private callbacks: Callbacks) {
        this.route = initial;
        const [width, height] = map.size;
        this.updateTerrain = this.setupTerrain();
        for (const points of lines) {
            line(this.trails, points, "road-edge");
            line(this.trails, points, "road");
        }
        for (const id of ["places", "regions", "trails"]) {
            const box = document.querySelector<HTMLInputElement>("#show-" + id)!;
            const layer = this.svg.querySelector<SVGGElement>("#" + id)!;
            box.onchange = () => { layer.style.display = box.checked ? "" : "none"; };
        }
        document.getElementById("fit")!.onclick = () => this.fit();
        document.getElementById("zoom-in")!.onclick = () => this.zoom(1.45);
        document.getElementById("zoom-out")!.onclick = () => this.zoom(1 / 1.45);
        this.bindNavigation();
        new ResizeObserver(() => {
            this.width = this.svg.clientWidth;
            this.height = this.svg.clientHeight;
            if (this.svg.closest(".compact")) {
                this.scale = Math.max(this.scale, this.width / width, this.height / height);
                this.view();
            } else if (this.fitted) this.fit();
            else this.view();
        }).observe(this.svg);
        this.show(initial);
    }

    private setupTerrain() {
        const tiles = terrainLayers(this.map).map(layer => {
            const [x, y] = layer.at ?? [0, 0];
            const [width, height] = layer.size ?? this.map.size;
            const image = draw(this.terrain, "image", {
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
                image.style.maskImage = gradient("right", x, width, this.map.size[0]) + ", " +
                    gradient("bottom", y, height, this.map.size[1]);
            }
            let ready = false;
            let visible = false;
            image.addEventListener("load", () => {
                ready = true;
                if (visible) image.setAttribute("opacity", "1");
            });
            image.addEventListener("error", () => {
                image.remove();
                if (!layer.minZoom) this.callbacks.error("Map artwork failed to load.");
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
        return () => {
            const topLeft = this.project([0, 0]);
            const bottomRight = this.project([this.width, this.height]);
            for (const update of tiles) update(this.scale / this.overview, topLeft, bottomRight);
        };
    }

    get tolerance() { return 18 / this.scale; }

    private get overview() {
        const [w, h] = this.map.size;
        return Math.min(this.width / w, this.height / h);
    }

    private project([x, y]: Point): Point {
        return [this.center[0] + (x - this.width / 2) / this.scale,
            this.center[1] + (y - this.height / 2) / this.scale];
    }

    private view() {
        const [w, h] = this.map.size;
        const bound = (n: number, span: number, limit: number) =>
            Math.max(Math.min(span / 2, limit / 2), Math.min(n, limit - span / 2));
        this.center = [bound(this.center[0], this.width / this.scale, w),
            bound(this.center[1], this.height / this.scale, h)];
        this.updateTerrain();
        const transform = `translate(${this.width / 2} ${this.height / 2}) scale(${this.scale}) translate(${-this.center[0]} ${-this.center[1]})`;
        for (const layer of [this.terrain, this.regions, this.trails, this.path, this.places, this.markers]) {
            layer.setAttribute("transform", transform);
        }
        this.labels();
        const target = (this.width < 500 ? 70 : 110) * this.map.kmPerUnit / this.scale;
        const base = 10 ** Math.floor(Math.log10(target));
        const km = base * ([5, 2, 1].find(n => n * base <= target) ?? 1);
        const scale = document.getElementById("scale")!;
        scale.style.width = (km * this.scale / this.map.kmPerUnit) + "px";
        scale.textContent = Number(km.toPrecision(3)) + " km";
    }

    fit() {
        if (!this.width || !this.height) return;
        const points = this.route.legs.flatMap(leg => leg.geometry);
        if (!points.length) points.push(...this.route.waypoints);
        const [w, h] = this.map.size;
        let left = w, right = 0, top = h, bottom = 0;
        for (const [x, y] of points) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
        this.center = [(left + right) / 2, (top + bottom) / 2];
        const small = this.width < 560;
        const padding = small ? 44 : 116;
        const cover = Math.max(this.width / w, this.height / h);
        const ideal = points.length > 1 ? Math.min((this.width - padding) / (right - left),
            (this.height - (small ? 102 : 140)) / (bottom - top), this.overview * 5) : cover;
        // Give a short hike some context while filling the viewport for the regional overview.
        this.scale = Math.max(this.overview, Math.min(ideal, Math.max(cover, ideal * 0.88)));
        this.fitted = true;
        this.view();
    }

    locate(point: Point) {
        this.center = point;
        this.scale = Math.max(this.scale, this.overview * 6);
        this.fitted = false;
        this.view();
    }

    private zoom(factor: number, position: Point = [this.width / 2, this.height / 2], anchor = this.project(position)) {
        this.scale = Math.max(this.overview, Math.min(this.overview * 14, this.scale * factor));
        this.center = [anchor[0] - (position[0] - this.width / 2) / this.scale,
            anchor[1] - (position[1] - this.height / 2) / this.scale];
        this.fitted = false;
        this.view();
    }

    private labels() {
        const small = this.width < 560;
        const more = this.scale > 1.5 * this.overview;
        this.svg.classList.toggle("overview", !small && !more);
        const position = ([x, y]: Point) => `translate(${x},${y}) scale(${1 / this.scale})`;
        this.regions.replaceChildren();
        this.places.replaceChildren();
        this.markers.replaceChildren();
        const compact = small && !more;
        for (const region of this.map.regions ?? []) {
            if (compact) continue;
            if (region.minor && !more) continue;
            const margin = (region.at[0] - this.center[0]) * this.scale;
            if (Math.abs(margin) + region.name.length * 4 > this.width / 2) continue;
            draw(this.regions, "text", {
                transform: position(region.at) + ` rotate(${region.angle ?? 0})`,
                "text-anchor": "middle", class: region.large ? "large" : region.water ? "water" : ""
            }, region.name);
        }
        const taken: { at: Point; width: number }[] = [];
        const label = (parent: SVGElement, place: Place, selected: boolean) => {
            if (!place.name) return;
            const width = place.name.length * (small ? 8 : selected ? 12 : 10);
            const gap = selected ? 28 : 17;
            const x = (place.at[0] - this.center[0]) * this.scale + this.width / 2;
            if (x < 0 || x > this.width) return;
            let side = place.side ?? "top";
            if ((side === "right" && x + gap + width > this.width) || (side === "left" && x < gap + width)) {
                side = "top";
            }
            const dx = side === "right" ? gap + width / 2 : side === "left" ? -gap - width / 2 :
                Math.max(width / 2 + 12 - x, Math.min(0, this.width - 12 - width / 2 - x));
            const dy = side === "bottom" ? gap : side === "top" ? -gap : 0;
            const at: Point = [place.at[0] + dx / this.scale, place.at[1] + dy / this.scale];
            if (taken.some(box => Math.abs(box.at[1] - at[1]) * this.scale < 21 &&
                Math.abs(box.at[0] - at[0]) * this.scale < (width + box.width) / 2 + 6)) return;
            taken.push({ at, width });
            draw(parent, "text", {
                x: dx, y: dy, "dominant-baseline": "central", class: "label",
                "text-anchor": "middle"
            }, place.name);
        };
        this.route.waypoints.forEach((point, i) => {
            const node = Object.values(this.map.nodes).find(p => distance(p.at, point) < 0.001);
            const group = draw(this.markers, "g", { transform: position(point), "data-stop": i });
            draw(group, "title", {}, `${i + 1}. ${placeName(this.map, point)}`);
            if (node && !compact) label(group, node, true);
            else if (node && i === 0) label(group, { ...node, side: "bottom" }, true);
            else if (node && i === this.route.waypoints.length - 1) label(group, { ...node, side: "left" }, true);
            draw(group, "circle", { r: small ? 11 : 14, class: "pin" });
            draw(group, "text", { class: "number", "text-anchor": "middle", y: 5 }, String(i + 1));
        });
        for (const [id, place] of Object.entries(this.map.nodes)) {
            if (!place.name || (place.minor && !more)) continue;
            if (this.route.waypoints.some(p => distance(p, place.at) * this.scale < 18)) continue;
            if (small && !more) continue;
            const group = draw(this.places, "g", {
                transform: position(place.at), "data-place": id, class: place.minor ? "minor" : ""
            });
            draw(group, "title", {}, "Add " + place.name);
            draw(group, "circle", { r: place.minor ? 3 : 4.5 });
            label(group, place, false);
        }
    }

    show(route: Route) {
        this.route = route;
        this.path.replaceChildren();
        const drawLeg = (leg: Leg, style: string) => line(this.path, leg.geometry, style + " " + leg.mode);
        route.legs.forEach(leg => drawLeg(leg, "outline"));
        route.legs.forEach(leg => drawLeg(leg, "route"));
        route.legs.forEach((leg, i) => line(this.path, leg.geometry, "grab").setAttribute("data-leg", String(i)));
        this.labels();
    }

    private pick(position: Point): Point {
        const point = this.project(position);
        let nearest = point;
        let threshold = 10 / this.scale;
        for (const node of Object.values(this.map.nodes)) {
            const gap = distance(node.at, point);
            if (node.name && gap < threshold) {
                nearest = node.at;
                threshold = gap;
            }
        }
        return nearest;
    }

    private bindNavigation() {
        const local = (e: MouseEvent): Point => {
            const rect = this.svg.getBoundingClientRect();
            return [e.clientX - rect.left, e.clientY - rect.top];
        };
        const pinchPosition = () => {
            const [a, b] = [...this.pointers.values()];
            const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            return { middle, separation: Math.max(1, distance(a, b)) };
        };
        let saved: Route;
        this.svg.onpointerdown = event => {
            if (event.button !== 0) return;
            const origin = local(event);
            this.svg.setPointerCapture(event.pointerId);
            this.pointers.set(event.pointerId, origin);
            if (this.pointers.size > 1) {
                if (this.drag?.edit) this.show(saved);
                this.drag = undefined;
                const { middle, separation } = pinchPosition();
                this.pinch = { separation, anchor: this.project(middle), scale: this.scale };
                return;
            }
            const target = (event.target as Element).closest<SVGElement>("[data-stop],[data-leg],[data-place]")?.dataset;
            saved = this.route;
            this.drag = { origin, center: this.center, moved: false };
            if (target?.stop !== undefined) this.drag.edit = { action: "move", index: Number(target.stop) };
            if (target?.leg !== undefined) this.drag.edit = { action: "insert", index: Number(target.leg) + 1 };
            if (target?.place) this.drag.place = this.map.nodes[target.place].at;
        };
        this.svg.onpointermove = event => {
            if (!this.pointers.has(event.pointerId)) return;
            const pos = local(event);
            this.pointers.set(event.pointerId, pos);
            if (this.pinch && this.pointers.size === 2) {
                const { middle, separation } = pinchPosition();
                this.zoom(this.pinch.scale * separation / this.pinch.separation / this.scale, middle, this.pinch.anchor);
                return;
            }
            const drag = this.drag;
            if (!drag || (!drag.moved && distance(pos, drag.origin) < 4)) return;
            drag.moved = true;
            if (drag.edit) {
                try {
                    this.show(this.callbacks.preview(drag.edit, this.pick(pos)));
                } catch {
                    this.show(saved);
                }
            } else {
                this.svg.classList.add("panning");
                this.fitted = false;
                this.center = [drag.center[0] + (drag.origin[0] - pos[0]) / this.scale,
                    drag.center[1] + (drag.origin[1] - pos[1]) / this.scale];
                this.view();
            }
        };
        const finish = (event: PointerEvent) => {
            if (!this.pointers.delete(event.pointerId)) return;
            const drag = this.drag;
            this.drag = undefined;
            this.pinch = undefined;
            this.svg.classList.remove("panning");
            if (!drag) return;
            if (event.type !== "pointerup") {
                if (drag.edit) this.show(saved);
                return;
            }
            if (drag.moved && !drag.edit) return;
            if (!drag.moved && drag.edit?.action === "move") return;
            const edit: Edit = drag.moved && drag.edit
                ? drag.edit
                : { action: "insert", index: saved.waypoints.length };
            try {
                this.callbacks.commit(this.callbacks.preview(edit, drag.place ?? this.pick(local(event))));
            } catch (error) {
                this.show(saved);
                this.callbacks.error((error as Error).message);
            }
        };
        this.svg.onpointerup = finish;
        this.svg.onpointercancel = finish;
        this.svg.onlostpointercapture = finish;
        this.svg.onwheel = event => {
            event.preventDefault();
            this.zoom(Math.exp(-event.deltaY * 0.002), local(event));
        };
        this.svg.onkeydown = event => {
            if (event.key === "+" || event.key === "=") this.zoom(1.45);
            if (event.key === "-") this.zoom(1 / 1.45);
        };
    }
}
