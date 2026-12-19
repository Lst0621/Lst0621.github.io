import type { Point, TerrainMap } from "../route_planner/map";
import { clipTracks, parseGpx } from "./geo";
import { directionArrowPath } from "./arrows";
import { loadStrava, parseStravaPage, parseStravaUrl } from "./strava";

type Track = { lines: Point[][]; name: string; url?: string };

export function trackOverlay(focus: (lines: Point[][]) => void) {
    const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
    const dialog = document.querySelector<HTMLDialogElement>("#import")!;
    const actions = document.getElementById("track-actions")!;
    const info = document.getElementById("track-info")!;
    const name = document.getElementById("track-name")!;
    const track = document.querySelector<SVGSVGElement>("#track")!;
    const arrows = document.getElementById("track-arrows")!;
    const dialogStatus = document.getElementById("import-status")!;
    const fileStatus = document.getElementById("file-status")!;
    const dropHint = document.getElementById("drop-hint")!;
    const input = document.querySelector<HTMLInputElement>("#strava-url")!;
    const token = document.querySelector<HTMLInputElement>("#strava-token")!;
    const links = document.getElementById("strava-links")!;
    const source = document.querySelector<HTMLAnchorElement>("#view-strava")!;
    const embed = document.querySelector<HTMLAnchorElement>("#save-route")!;
    const gpx = document.querySelector<HTMLAnchorElement>("#get-gpx")!;
    const submit = button("load-track");
    let map: TerrainMap | undefined;
    let title = "";
    let active: Track | undefined;
    let request: AbortController | undefined;
    let visible: Point[][] = [];
    let scale = 1;

    function cancel() {
        request?.abort();
        request = undefined;
        token.value = "";
        submit.disabled = false;
    }

    function render() {
        const d = visible.map(segment => "M" + segment.join(" ")).join("");
        for (const path of track.querySelectorAll("#track-halo, #track-line")) path.setAttribute("d", d);
        arrows.setAttribute("d", directionArrowPath(visible, scale));
        info.hidden = !active || !map?.bounds;
        name.replaceChildren();
        if (info.hidden || !active || !map) return;
        button("find-track").disabled = !visible.length;
        if (!visible.length) {
            name.textContent = "Track outside " + title;
            return;
        }
        if (active.url) {
            const link = document.createElement("a");
            link.textContent = "View on Strava";
            link.href = active.url;
            link.target = "_blank";
            link.rel = "noreferrer";
            name.append(link);
        } else {
            name.textContent = active.name;
        }
        const [west, south, east, north] = map.bounds!;
        if (active.lines.some(line => line.some(([x, y]) => x < west || x > east || y < south || y > north))) {
            name.append(" · Clipped");
        }
    }

    // A failed replacement must leave any track already displayed intact.
    async function importTrack(read: (signal: AbortSignal) => Promise<Track>) {
        cancel();
        if (!map?.bounds) return;
        const status = dialog.open ? dialogStatus : fileStatus;
        const controller = request = new AbortController();
        submit.disabled = true;
        status.textContent = "Checking overlap…";
        try {
            const incoming = await read(controller.signal);
            if (controller.signal.aborted) return;
            const pieces = clipTracks(map, incoming.lines);
            if (!pieces.length) {
                status.textContent = "No overlap with " + title + ". Choose a different map or track.";
                return;
            }
            active = incoming;
            visible = pieces;
            render();
            status.textContent = "";
            if (dialog.open) dialog.close();
            focus(visible);
        } catch (error) {
            if (!controller.signal.aborted) status.textContent = (error as Error).message;
        } finally {
            if (request === controller) cancel();
        }
    }

    button("dismiss-notice").onclick = () => { fileStatus.textContent = ""; };
    button("add-track").onclick = () => {
        if (!map?.bounds) return;
        cancel();
        document.getElementById("selection")!.textContent = "Only the section within the " + title + " map will be drawn.";
        fileStatus.textContent = dialogStatus.textContent = "";
        dialog.showModal();
    };
    dialog.onclose = cancel;
    button("find-track").onclick = () => focus(visible);
    button("remove-track").onclick = () => {
        active = undefined;
        visible = [];
        render();
    };

    input.oninput = () => {
        if (request) cancel();
        dialogStatus.textContent = "";
        links.hidden = true;
        if (!input.value.trim()) return;
        try {
            const parsed = parseStravaUrl(input.value);
            source.href = parsed.url;
            embed.hidden = parsed.kind !== "routes";
            if (!embed.hidden) embed.href = "https://strava-embeds.com/route/" + parsed.id;
            gpx.hidden = parsed.kind !== "activities";
            if (!gpx.hidden) gpx.href = parsed.url + "/export_gpx";
            links.hidden = false;
        } catch {
            // Show incomplete URL errors only on submission.
        }
    };

    document.querySelector<HTMLFormElement>("#strava-form")!.onsubmit = event => {
        event.preventDefault();
        const url = input.value, key = token.value;
        void importTrack(async signal => {
            const parsed = parseStravaUrl(url);
            const lines = await loadStrava(url, key, signal);
            return { lines, name: "Strava", url: parsed.url };
        });
    };

    function readFile(selected: File) {
        void importTrack(async () => {
            if (selected.size > 32 * 1024 * 1024) throw new Error("Choose a file smaller than 32 MB.");
            const data = await selected.text();
            const lines = /\.html?$/i.test(selected.name) ? parseStravaPage(data) : parseGpx(data);
            return { lines, name: selected.name.replace(/\.(?:gpx|html?)$/i, "") };
        });
    }
    for (const file of document.querySelectorAll<HTMLInputElement>(".choose-file input")) {
        file.onchange = () => {
            if (file.files?.length) readFile(file.files[0]);
            file.value = "";
        };
    }
    // A cancelled OS drag can stop sending dragover without a final dragleave.
    let hintTimer: number;
    window.addEventListener("dragover", event => {
        if (!event.dataTransfer?.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = map?.bounds ? "copy" : "none";
        dropHint.hidden = dialog.open;
        window.clearTimeout(hintTimer);
        hintTimer = window.setTimeout(() => { dropHint.hidden = true; }, 800);
    });
    window.addEventListener("dragleave", event => {
        if (!event.relatedTarget) dropHint.hidden = true;
    });
    window.addEventListener("drop", event => {
        dropHint.hidden = true;
        const dropped = event.dataTransfer?.files[0];
        if (!dropped) return;
        event.preventDefault();
        if (map?.bounds) readFile(dropped);
    });

    function setMap(selected?: TerrainMap, label = "") {
        cancel();
        if (dialog.open) dialog.close();
        map = selected;
        title = label;
        actions.hidden = !map?.bounds;
        fileStatus.textContent = "";
        dropHint.hidden = true;
        dropHint.textContent = map?.bounds ? "Drop a GPX file or saved Strava route" : "Choose a real-world map to import a track";
        if (map) {
            track.setAttribute("width", String(map.size[0]));
            track.setAttribute("height", String(map.size[1]));
        }
        visible = active && map?.bounds ? clipTracks(map, active.lines) : [];
        render();
    }
    function setScale(value: number) {
        if (value === scale) return;
        scale = value;
        arrows.setAttribute("d", directionArrowPath(visible, scale));
    }
    return { setMap, setScale };
}
