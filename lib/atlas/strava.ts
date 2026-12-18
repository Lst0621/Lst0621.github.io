import type { Point } from "../route_planner/map";

const linkError = "Use a full Strava link such as strava.com/routes/123 or strava.com/activities/123.";

export function parseStravaUrl(input: string): { kind: "routes" | "activities"; id: string; url: string } {
    const text = input.trim();
    let link: URL;
    try {
        link = new URL(text.includes("://") ? text : "https://" + text);
    } catch {
        throw new Error(linkError);
    }
    if (link.hostname === "strava.app.link") {
        throw new Error("Open the short link first, then paste the full Strava route or activity URL.");
    }
    if (link.protocol !== "https:" || link.port || link.username || link.password) throw new Error(linkError);

    const match = link.hostname === "strava-embeds.com"
        ? /^\/(route|activity)\/([1-9]\d{0,19})\/?$/.exec(link.pathname)
        : /^(?:www\.|m\.)?strava\.com$/.test(link.hostname)
            && /^\/(routes|activities)\/([1-9]\d{0,19})\/?$/.exec(link.pathname);
    if (!match) throw new Error(linkError);
    const kind = match[1] === "route" || match[1] === "routes" ? "routes" : "activities";
    // Keep the digits as text. Strava route IDs can exceed Number.MAX_SAFE_INTEGER.
    const id = match[2];
    return { kind, id, url: `https://www.strava.com/${kind}/${id}` };
}

function coordinates(data: unknown, order: "latlng" | "lnglat"): Point[][] {
    const result: Point[][] = [];
    let segment: Point[] = [];
    const invalid = "Strava returned invalid GPS coordinates.";
    for (const point of Array.isArray(data) ? data : []) {
        if (point === null) {
            // Never draw a shortcut across a missing stretch.
            if (segment.length >= 2) result.push(segment);
            segment = [];
            continue;
        }
        if (!Array.isArray(point)) throw new Error(invalid);
        const [lng, lat] = order === "lnglat" ? point : [point[1], point[0]];
        if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            throw new Error(invalid);
        }
        segment.push([lng, lat]);
    }
    if (segment.length >= 2) result.push(segment);
    if (!result.length) throw new Error("Strava returned no usable GPS track. Try a GPX file.");
    return result;
}

// A user-saved public route embed includes [longitude, latitude, elevation] in
// one JSON script. Never mount the HTML, execute scripts or request linked assets.
export function parseStravaPage(text: string): Point[][] {
    const scripts = /<script\b([^<>]*)>([\s\S]*?)<\/script\s*>/gi;
    let match;
    while ((match = scripts.exec(text))) {
        if (!/\sid\s*=\s*["']__ROUTE_DATA__["']/i.test(match[1]) ||
            !/\stype\s*=\s*["']application\/json["']/i.test(match[1])) continue;
        let route;
        try {
            route = JSON.parse(match[2]);
        } catch {
            throw new Error("This saved Strava route contains invalid JSON.");
        }
        return coordinates(route?.coordinates, "lnglat");
    }
    throw new Error("This page has no route coordinates. Save the public route embed or import a GPX file.");
}

export async function loadStrava(input: string, accessToken = "", signal?: AbortSignal): Promise<Point[][]> {
    const { kind, id } = parseStravaUrl(input);
    const token = accessToken.trim();
    if (!token && kind === "routes" && typeof location !== "undefined" && location.hostname === "127.0.0.1") {
        // The optional local preview server can read public embeds. Static pages
        // use Strava's API or the exact same parser on a saved embed instead.
        const page = await fetch("/_atlas/routes/" + id, {
            headers: { "X-Atlas": "route" }, credentials: "omit", redirect: "error", signal
        });
        if (page.ok) return parseStravaPage(await page.text());
    }
    const permission = kind === "activities"
        ? "Direct import requires the activity owner's access token with activity:read permission."
        : "The Strava API requires a read access token.";
    if (!token) throw new Error(kind === "activities"
        ? "Export GPX on Strava and choose the file here. " + permission
        : "Save the route embed as HTML and choose that file here, or use a GPX file or Strava read token.");

    // Fetch the original coordinate stream, without the rest of the athlete's profile.
    const query = kind === "activities" ? "?keys=latlng&key_by_type=true" : "";
    const endpoint = `https://www.strava.com/api/v3/${kind}/${id}/streams${query}`;
    let response: Response;
    try {
        response = await fetch(endpoint, {
            headers: { Authorization: "Bearer " + token },
            cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal
        });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new Error("Could not reach Strava. Check your connection or import a GPX file.");
    }
    if (response.status === 429) throw new Error("Strava's request limit was reached. Try later or import GPX.");
    if ([401, 403, 404].includes(response.status)) {
        throw new Error("Strava cannot share this track. " + permission + " Check the link or import GPX.");
    }
    if (!response.ok) throw new Error("Strava is unavailable. Try again or import a GPX file.");
    // Activity streams are keyed by type. Route streams can be an array instead.
    const streams = await response.json();
    const stream = Array.isArray(streams) ? streams.find(item => item?.type === "latlng") : streams?.latlng;
    return coordinates(stream?.data, "latlng");
}
