import { Dataset, Point, distance, inBounds, length } from "./map";
import { Leg, Mode, Router } from "./routing";

export interface Route {
    schemaVersion: 1;
    activity: "hiking";
    mapId: string;
    mapRevision: number;
    networkRevision: number;
    name: string;
    paceKmPerHour: number;
    hoursPerDay: number;
    waypoints: Point[];
    legs: Leg[];
}

export function emptyRoute(map: Dataset): Route {
    return {
        schemaVersion: 1, activity: "hiking", mapId: map.id,
        mapRevision: map.mapRevision, networkRevision: map.networkRevision,
        name: "Untitled hike", paceKmPerHour: 4, hoursPerDay: 8, waypoints: [], legs: []
    };
}

export function exampleRoute(map: Dataset, router: Router): Route {
    const waypoints = map.example.stops.map(id => map.nodes[id].at);
    const route = { ...emptyRoute(map), name: map.example.name };
    return rebuild(route, router, waypoints, waypoints.slice(1).map(() => "trail"));
}

export function summary(route: Route, map: Dataset) {
    const distances = route.legs.map(leg => length(leg.geometry) * map.kmPerUnit);
    const km = distances.reduce((sum, d) => sum + d, 0);
    const hours = km / route.paceKmPerHour;
    return { km, hours, days: Math.ceil(hours / route.hoursPerDay), distances };
}

export function modes(route: Route): Mode[] {
    return route.legs.map(leg => leg.mode);
}

// Build a complete new route before publishing the edit. Unchanged legs keep their saved paths.
function rebuild(route: Route, router: Router, points: Point[], travel: Mode[]): Route {
    const legs = travel.map((mode, i) => {
        const old = route.legs.find((leg, j) => mode === leg.mode &&
            points[i] === route.waypoints[j] && points[i + 1] === route.waypoints[j + 1]);
        return old ?? router.route(points[i], points[i + 1], mode);
    });
    return { ...route, waypoints: points, legs };
}

export function editPoint(route: Route, router: Router, point: Point, tolerance: number,
                          index: number, action: "insert" | "move", mode: Mode): Route {
    const points = [...route.waypoints];
    const travel = modes(route);
    if (action === "insert" && index === points.length && index > 0 &&
        mode === "trail" && travel[index - 2] !== "trail") {
        // Connect a manual leg to the network only when its end is within snapping range.
        try {
            points[index - 1] = router.resolve(points[index - 1], "trail", tolerance);
        } catch {
            throw new Error("Your last stop is off-trail. Move it onto a trail or continue in Manual.");
        }
    }
    if (action === "insert" && points.length) {
        const inherited = index === points.length ? mode : travel[Math.max(0, index - 1)];
        travel.splice(Math.max(0, index - 1), 0, inherited);
    }
    const onTrail = travel[index - 1] === "trail" || travel[index] === "trail" || (!travel.length && mode === "trail");
    const target = router.resolve(point, onTrail ? "trail" : "manual", tolerance);
    points.splice(index, action === "move" ? 1 : 0, target);
    return rebuild(route, router, points, travel);
}

export function removePoint(route: Route, router: Router, index: number): Route {
    const points = [...route.waypoints];
    const travel = modes(route);
    points.splice(index, 1);
    // A shortcut spanning a manual section must still allow off-trail endpoints.
    if (index > 0 && travel[index] === "manual") travel[index - 1] = "manual";
    if (travel.length) travel.splice(Math.min(index, travel.length - 1), 1);
    return rebuild(route, router, points, travel);
}

export function reorder(route: Route, router: Router, from: number, to: number): Route {
    const points = [...route.waypoints];
    points.splice(to, 0, ...points.splice(from, 1));
    return rebuild(route, router, points, modes(route));
}

export function reverseRoute(route: Route, router: Router): Route {
    return rebuild(route, router, [...route.waypoints].reverse(), modes(route).reverse());
}

export function recalculate(route: Route, map: Dataset, router: Router, tolerance: number): Route {
    const travel = modes(route);
    const points = route.waypoints.map((point, i) => {
        if (travel[i - 1] !== "trail" && travel[i] !== "trail") return point;
        return router.resolve(point, "trail", tolerance);
    });
    return rebuild({ ...route, networkRevision: map.networkRevision, legs: [] }, router, points, travel);
}

export class History {
    private past: Route[] = [];
    private future: Route[] = [];

    constructor(public current: Route) {}

    get canUndo() { return this.past.length > 0; }
    get canRedo() { return this.future.length > 0; }

    commit(route: Route) {
        if (route === this.current) return;
        this.past.push(this.current);
        if (this.past.length > 80) this.past.shift();
        this.current = route;
        this.future = [];
    }

    undo() {
        if (!this.past.length) return;
        this.future.push(this.current);
        this.current = this.past.pop()!;
    }

    redo() {
        if (!this.future.length) return;
        this.past.push(this.current);
        this.current = this.future.pop()!;
    }
}

export function readRoute(value: unknown, map: Dataset, router: Router): Route {
    const data = value as Route;
    if (data?.schemaVersion !== 1) throw new Error("Expected a Kuibu route file, version 1.");
    if (data.activity !== "hiking") throw new Error("Choose a hiking route.");
    if (data.mapId !== map.id) throw new Error("Open this hike on its own map.");
    if (data.mapRevision !== map.mapRevision) throw new Error("This file uses a different map scale or coordinate system.");
    if (!Number.isInteger(data.networkRevision) || data.networkRevision < 1 ||
        typeof data.name !== "string" || !data.name.trim() || data.name.length > 100 ||
        !Number.isFinite(data.paceKmPerHour) || data.paceKmPerHour < 0.1 || data.paceKmPerHour > 20 ||
        !Number.isFinite(data.hoursPerDay) || data.hoursPerDay < 0.1 || data.hoursPerDay > 24 ||
        !Array.isArray(data.waypoints) || !Array.isArray(data.legs) ||
        data.legs.length !== Math.max(0, data.waypoints.length - 1) ||
        !data.waypoints.every(point => inBounds(point, map))) {
        throw new Error("Check the route name, hiking settings and waypoints.");
    }
    data.legs.forEach((leg, i) => {
        if (!leg || !["trail", "manual"].includes(leg.mode) || !Array.isArray(leg.geometry) ||
            leg.geometry.length < 2 || (leg.mode === "manual" && leg.geometry.length !== 2) ||
            !leg.geometry.every(point => inBounds(point, map)) ||
            distance(leg.geometry[0], data.waypoints[i]) > 0.00001 ||
            distance(leg.geometry[leg.geometry.length - 1], data.waypoints[i + 1]) > 0.00001) {
            throw new Error(`Invalid path between stops ${i + 1} and ${i + 2}.`);
        }
        if (leg.mode === "trail" && data.networkRevision === map.networkRevision) {
            router.resolve(data.waypoints[i], "trail", 0.00001);
            router.resolve(data.waypoints[i + 1], "trail", 0.00001);
        }
    });
    return data;
}
