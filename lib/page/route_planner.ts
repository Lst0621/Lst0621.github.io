import { Atlas } from "../route_planner/atlas";
import { Dataset, listMaps, loadDataset, placeName, Point } from "../route_planner/map";
import { HikingRouter, Mode } from "../route_planner/routing";
import {
    History, Route, editPoint, emptyRoute, exampleRoute, readRoute, recalculate,
    removePoint, reorder, reverseRoute, summary
} from "../route_planner/route";

function element<T extends HTMLElement = HTMLElement>(id: string): T {
    return document.getElementById(id) as T;
}

const button = (id: string) => element<HTMLButtonElement>(id);
const input = (id: string) => element<HTMLInputElement>(id);
const notice = element("message");
let noticeTimeout = 0;

function message(text: string, duration = 4400) {
    clearTimeout(noticeTimeout);
    notice.textContent = text;
    notice.hidden = false;
    if (duration) noticeTimeout = window.setTimeout(() => { notice.hidden = true; }, duration);
}

function icon(id: string) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const use = document.createElementNS(svg.namespaceURI, "use");
    use.setAttribute("href", "#" + id);
    svg.append(use);
    return svg;
}

function control(label: string, className: string, glyph?: string) {
    const node = document.createElement("button");
    node.title = label;
    node.setAttribute("aria-label", label);
    node.className = className;
    if (glyph) node.append(icon(glyph));
    return node;
}

function number(n: number) {
    return n.toLocaleString("en-US", { maximumFractionDigits: n < 1000 ? 1 : 0 });
}

function metric(id: string, value: number, unit: string) {
    const suffix = document.createElement("small");
    suffix.textContent = unit;
    element(id).replaceChildren(number(value) + " ", suffix);
}

function download(route: Route) {
    const link = document.createElement("a");
    link.download = (route.name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "hike") + ".json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(route, null, 2)], { type: "application/json" }));
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function readDraft(key: string, map: Dataset, router: HikingRouter) {
    try {
        const draft = localStorage.getItem(key);
        if (draft) return readRoute(JSON.parse(draft), map, router);
    } catch {
        message("Couldn’t reopen the local draft. Showing the example hike.");
    }
    return exampleRoute(map, router);
}

function planner(map: Dataset) {
    const router = new HikingRouter(map);
    const key = "wayfarer:" + map.id;
    const history = new History(readDraft(key, map, router));
    const current = () => history.current;
    const archived = () => current().networkRevision !== map.networkRevision;
    let mode: Mode = "trail";
    const atlas: Atlas = new Atlas(map, router.lines, current(), {
        preview(edit, point) {
            if (archived()) throw new Error("Recalculate the saved route before editing it.");
            return editPoint(current(), router, point, atlas.tolerance, edit.index, edit.action, mode);
        },
        commit, error: message
    });

    function render(save = true) {
        const route = current();
        const stats = summary(route, map);
        atlas.show(route);
        element("name").textContent = route.name;
        metric("distance", stats.km, "km");
        metric("time", stats.hours, "h");
        element("days").textContent = String(stats.days);
        document.querySelector("dl")!.classList.toggle("compact",
            stats.days >= 1000 || stats.km >= 10000 || stats.hours >= 10000);
        element("pace").textContent = `${route.paceKmPerHour} km/h · ${route.hoursPerDay} h/day`;
        element("count").textContent = String(route.waypoints.length);
        element("empty").hidden = route.waypoints.length > 0;
        button("undo").disabled = !history.canUndo;
        button("redo").disabled = !history.canRedo;
        button("reverse").disabled = route.waypoints.length < 2 || archived();
        button("clear").disabled = route.waypoints.length === 0;
        button("export").disabled = route.waypoints.length === 0;
        button("add").disabled = archived();
        element("archived").hidden = !archived();
        const stops = element("stops");
        stops.replaceChildren();
        route.waypoints.forEach((point, index) => {
            const li = document.createElement("li");
            li.dataset.index = String(index);
            const row = document.createElement("div");
            row.className = "stop";
            const name = placeName(map, point);
            const grip = control("Reorder " + name, "grip", "grip");
            grip.disabled = archived() || route.waypoints.length < 2;
            enableReorder(grip, index);
            const locate = control("Show " + name + " on the map", "locate");
            const badge = document.createElement("span");
            badge.className = "badge";
            badge.textContent = String(index + 1);
            locate.append(badge, name);
            locate.onclick = () => atlas.locate(point);
            const remove = control("Remove " + name, "icon", "cross");
            remove.disabled = archived();
            remove.onclick = () => change(() => removePoint(current(), router, index));
            row.append(grip, locate, remove);
            li.append(row);
            const leg = route.legs[index];
            if (leg) {
                const details = document.createElement("div");
                details.className = "leg " + leg.mode;
                const km = stats.distances[index];
                details.textContent = `${number(km)} km  ·  ${number(km / route.paceKmPerHour)} h` +
                    (leg.mode === "manual" ? "  ·  Manual" : "");
                li.append(details);
            }
            stops.append(li);
        });
        if (save) {
            try {
                localStorage.setItem(key, JSON.stringify(route));
            } catch {
                message("Draft storage unavailable. Export JSON to keep this hike.");
            }
        }
    }

    function commit(route: Route) {
        notice.hidden = true;
        history.commit(route);
        render();
    }

    function change(edit: () => Route) {
        try {
            commit(edit());
        } catch (error) {
            message((error as Error).message);
        }
    }

    function enableReorder(grip: HTMLButtonElement, index: number) {
        function move(to: number) {
            if (to < 0 || to >= current().waypoints.length || to === index) return;
            change(() => reorder(current(), router, index, to));
            element("stops").querySelectorAll<HTMLButtonElement>(".grip")[to]?.focus();
        }
        grip.onkeydown = event => {
            if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
            event.preventDefault();
            move(index + (event.key === "ArrowDown" ? 1 : -1));
        };
        grip.onpointerdown = event => {
            grip.setPointerCapture(event.pointerId);
            let target: HTMLElement | null = null;
            grip.onpointermove = e => {
                target?.classList.remove("over");
                target = document.elementFromPoint(e.clientX, e.clientY)?.closest("#stops li") ?? null;
                target?.classList.add("over");
            };
            grip.onlostpointercapture = () => {
                target?.classList.remove("over");
                grip.onpointermove = null;
                grip.onpointerup = null;
            };
            grip.onpointerup = () => { if (target) move(Number(target.dataset.index)); };
        };
    }

    function setMode(next: Mode) {
        mode = next;
        button("follow").setAttribute("aria-pressed", String(mode === "trail"));
        button("manual").setAttribute("aria-pressed", String(mode === "manual"));
        message(mode === "manual" ? "New legs will be straight lines across any terrain." :
            "New legs will follow the shortest trail.", 2600);
    }

    button("follow").onclick = () => setMode("trail");
    button("manual").onclick = () => setMode("manual");
    button("reverse").onclick = () => change(() => reverseRoute(current(), router));
    button("clear").onclick = () => {
        const { paceKmPerHour, hoursPerDay } = current();
        commit({ ...emptyRoute(map), paceKmPerHour, hoursPerDay });
        atlas.fit();
    };
    button("reset").onclick = () => {
        commit(exampleRoute(map, router));
        atlas.fit();
    };
    button("load-current").textContent = "load " + map.example.name;
    button("load-current").onclick = () => button("reset").click();
    button("recalculate").onclick = () => change(() => recalculate(current(), map, router, atlas.tolerance));
    button("undo").onclick = () => { notice.hidden = true; history.undo(); render(); };
    button("redo").onclick = () => { notice.hidden = true; history.redo(); render(); };

    const editName = input("new-name");
    button("rename").onclick = () => {
        button("rename").hidden = true;
        editName.hidden = false;
        editName.value = current().name;
        editName.select();
    };
    editName.onblur = () => {
        editName.hidden = true;
        button("rename").hidden = false;
        const name = editName.value.trim();
        if (name && name !== current().name) commit({ ...current(), name });
    };
    editName.onkeydown = e => {
        if (e.key === "Escape") editName.value = current().name;
        if (e.key === "Enter" || e.key === "Escape") editName.blur();
    };

    const prefs = element<HTMLDialogElement>("preferences");
    button("settings").onclick = () => {
        input("speed").value = String(current().paceKmPerHour);
        input("hours").value = String(current().hoursPerDay);
        prefs.showModal();
    };
    element("hiking-form").onsubmit = event => {
        event.preventDefault();
        commit({ ...current(), paceKmPerHour: input("speed").valueAsNumber, hoursPerDay: input("hours").valueAsNumber });
        prefs.close();
    };
    button("help").onclick = () => element<HTMLDialogElement>("guide").showModal();
    document.querySelectorAll<HTMLButtonElement>("[data-close]").forEach(b => {
        b.onclick = () => b.closest("dialog")!.close();
    });

    button("export").onclick = () => download(current());
    const file = input("file");
    button("import").onclick = () => file.click();
    file.onchange = async () => {
        const selection = file.files?.[0];
        file.value = "";
        if (!selection) return;
        try {
            const data: unknown = JSON.parse(await selection.text());
            const route = readRoute(data, map, router);
            commit(route);
            atlas.fit();
            if (archived()) message("Viewing a saved path from another trail revision.");
        } catch (error) {
            message(error instanceof SyntaxError ? "Select a valid route JSON file." : (error as Error).message);
        }
    };

    const search = input("search");
    const results = element("results");
    const places = Object.values(map.nodes).filter(n => n.name).sort((a, b) => a.name!.localeCompare(b.name!));
    const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    function choosePlace(point: Point) {
        results.hidden = true;
        search.value = "";
        search.blur();
        if (archived()) {
            atlas.locate(point);
            return;
        }
        change(() => editPoint(current(), router, point, atlas.tolerance, current().waypoints.length, "insert", mode));
        atlas.fit();
    }
    function find() {
        const query = fold(search.value.trim());
        results.replaceChildren();
        for (const place of places) {
            const names = [place.name!, ...(place.aliases ?? [])];
            if (!names.some(name => fold(name).includes(query))) continue;
            const item = control((archived() ? "Show " : "Add ") + place.name, "");
            item.append(place.name!, icon(archived() ? "focus" : "plus"));
            item.onclick = () => choosePlace(place.at);
            results.append(item);
        }
        if (!results.childElementCount) results.textContent = "No matching places";
        results.hidden = false;
    }
    search.oninput = find;
    search.onfocus = find;
    search.onkeydown = e => {
        if (e.key === "Enter") results.querySelector("button")?.click();
        if (e.key === "ArrowDown") {
            e.preventDefault();
            results.querySelector("button")?.focus();
        }
    };
    button("add").onclick = () => { search.focus(); find(); };

    const layers = element("layers-panel");
    function layersOpen(open: boolean) {
        button("layers").setAttribute("aria-expanded", String(open));
        layers.hidden = !open;
    }
    button("layers").onclick = () => layersOpen(Boolean(layers.hidden));
    document.addEventListener("pointerdown", event => {
        const target = event.target as Element;
        if (!target.closest("#finder")) results.hidden = true;
        if (!target.closest("#layers, #layers-panel")) layersOpen(false);
    });
    element("finder").addEventListener("focusout", event => {
        if (event.relatedTarget instanceof Node && !element("finder").contains(event.relatedTarget)) {
            results.hidden = true;
        }
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") {
            results.hidden = true;
            search.blur();
            layersOpen(false);
        }
        if (event.target instanceof HTMLInputElement || document.querySelector("dialog[open]")) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
            event.preventDefault();
            button(event.shiftKey ? "redo" : "undo").click();
        }
    });
    button("collapse").onclick = () => {
        const compact = document.querySelector("main")!.classList.toggle("compact");
        button("collapse").setAttribute("aria-expanded", String(!compact));
        button("collapse").setAttribute("aria-label", compact ? "Expand planner" : "Collapse planner");
        document.querySelector("aside")!.scrollTop = 0;
        if (!compact) atlas.fit();
    };
    render(false);
}

async function start() {
    const registry = await listMaps();
    const id = new URLSearchParams(location.search).get("map") ?? registry[0]?.id;
    const entry = registry.find(item => item.id === id);
    if (!entry) throw new Error("This map is unavailable. Choose an installed map.");
    const picker = element<HTMLSelectElement>("maps");
    for (const item of registry) picker.add(new Option(item.name, item.id));
    picker.value = entry.id;
    picker.onchange = () => { location.search = "?map=" + encodeURIComponent(picker.value); };
    picker.hidden = registry.length === 1;
    element("map-name").hidden = !picker.hidden;
    element("map-name").textContent = entry.name;
    planner(await loadDataset(entry));
}

start().catch(error => message(error.message, 0));
