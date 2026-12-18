import type { Point, TerrainMap } from "../route_planner/map";
import { clipTracks, parseGpx } from "./geo";
import { loadStrava, parseStravaPage, parseStravaUrl } from "./strava";

type Track = { lines: Point[][]; name: string; url?: string };

export function trackOverlay(focus: (lines: Point[][]) => void) {
    const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
    const dialog = document.querySelector<HTMLDialogElement>("#import")!;
    const open = button("add-track");
    const info = document.getElementById("track-info")!;
    const name = document.getElementById("track-name")!;
    const track = document.querySelector<SVGSVGElement>("#track")!;
    const status = document.getElementById("import-status")!;
    const input = document.querySelector<HTMLInputElement>("#strava-url")!;
    const token = document.querySelector<HTMLInputElement>("#strava-token")!;
    const file = document.querySelector<HTMLInputElement>("#track-file")!;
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

    function cancel() {
        request?.abort();
        request = undefined;
        token.value = "";
        submit.disabled = false;
    }

    function render() {
        const d = visible.map(segment => "M" + segment.join(" ")).join("");
        for (const path of track.querySelectorAll("path")) path.setAttribute("d", d);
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
            dialog.close();
            focus(visible);
        } catch (error) {
            if (!controller.signal.aborted) status.textContent = (error as Error).message;
        } finally {
            if (request === controller) cancel();
        }
    }

    open.onclick = () => {
        if (!map?.bounds) return;
        document.getElementById("selection")!.textContent = "Only the section within the " + title + " map will be drawn.";
        status.textContent = "";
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
        status.textContent = "";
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
    file.onchange = () => {
        if (file.files?.length) readFile(file.files[0]);
        file.value = "";
    };
    dialog.ondragover = event => event.preventDefault();
    dialog.ondrop = event => {
        event.preventDefault();
        const dropped = event.dataTransfer?.files[0];
        if (dropped) readFile(dropped);
    };

    return (selected?: TerrainMap, label = "") => {
        cancel();
        if (dialog.open) dialog.close();
        map = selected;
        title = label;
        open.hidden = !map?.bounds;
        if (map) {
            track.setAttribute("width", String(map.size[0]));
            track.setAttribute("height", String(map.size[1]));
        }
        visible = active && map?.bounds ? clipTracks(map, active.lines) : [];
        render();
    };
}
