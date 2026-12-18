import { Dataset, Point, distance, inBounds, length, trailLines } from "./map";

export type Mode = "trail" | "manual";
export interface Leg {
    mode: Mode;
    geometry: Point[];
}

export interface Router {
    resolve(point: Point, mode: Mode, tolerance: number): Point;
    route(start: Point, end: Point, mode: Mode): Leg;
}

interface Snap {
    edge: number;
    // Integer values identify polyline vertices. The fractional part locates a point on a segment.
    index: number;
    point: Point;
}

interface Arc {
    from: string;
    to: string;
    geometry: Point[];
    cost: number;
}

interface Visit {
    node: string;
    cost: number;
}

class MinQueue {
    private heap: Visit[] = [];

    push(entry: Visit): void {
        let index = this.heap.length;
        while (index > 0) {
            const parent = (index - 1) >> 1;
            if (this.heap[parent].cost <= entry.cost) break;
            this.heap[index] = this.heap[parent];
            index = parent;
        }
        this.heap[index] = entry;
    }

    pop(): Visit | undefined {
        const first = this.heap[0];
        const last = this.heap.pop();
        if (!last || !this.heap.length) return first;
        let index = 0;
        while (2 * index + 1 < this.heap.length) {
            let child = 2 * index + 1;
            if (this.heap[child + 1]?.cost < this.heap[child].cost) child++;
            if (this.heap[child].cost >= last.cost) break;
            this.heap[index] = this.heap[child];
            index = child;
        }
        this.heap[index] = last;
        return first;
    }
}

function shortestPath(graph: Map<string, Arc[]>, start: string, end: string): Point[] {
    const queue = new MinQueue();
    const costs = new Map([[start, 0]]);
    const previous = new Map<string, Arc>();
    queue.push({ node: start, cost: 0 });
    for (let visit = queue.pop(); visit; visit = queue.pop()) {
        if (visit.node === end) {
            const path: Arc[] = [];
            for (let node = end; node !== start;) {
                const arc = previous.get(node)!;
                path.push(arc);
                node = arc.from;
            }
            return path.reverse().flatMap((arc, i) => i === 0 ? arc.geometry : arc.geometry.slice(1));
        }
        if (visit.cost !== costs.get(visit.node)) continue;
        for (const arc of graph.get(visit.node) ?? []) {
            const cost = visit.cost + arc.cost;
            if (cost >= (costs.get(arc.to) ?? Infinity)) continue;
            costs.set(arc.to, cost);
            previous.set(arc.to, arc);
            queue.push({ node: arc.to, cost });
        }
    }
    throw new Error("No connecting trail. Pick another point or use Manual.");
}

export class HikingRouter implements Router {
    readonly lines: Point[][];

    constructor(private map: Dataset) {
        this.lines = trailLines(map);
    }

    private snap(point: Point, tolerance: number): Snap {
        let best: Snap | undefined;
        let nearest = Infinity;
        this.lines.forEach((line, edge) => {
            for (let i = 1; i < line.length; i++) {
                const [x, y] = line[i - 1];
                const dx = line[i][0] - x;
                const dy = line[i][1] - y;
                const norm = dx * dx + dy * dy;
                if (!norm) continue;
                const t = ((point[0] - x) * dx + (point[1] - y) * dy) / norm;
                const fraction = Math.min(1, Math.max(0, t));
                const projected: Point = [x + dx * fraction, y + dy * fraction];
                const gap = distance(point, projected);
                if (gap < nearest) {
                    nearest = gap;
                    best = { edge, index: i - 1 + fraction, point: projected };
                }
            }
        });
        if (!best || nearest > tolerance) {
            throw new Error("Choose a point on a trail, or switch to Manual for off-trail walking.");
        }
        return best;
    }

    resolve(point: Point, mode: Mode, tolerance: number): Point {
        if (!inBounds(point, this.map)) throw new Error("Choose a point inside the map.");
        return mode === "manual" ? point : this.snap(point, tolerance).point;
    }

    route(start: Point, end: Point, mode: Mode): Leg {
        if (mode === "manual") return { mode, geometry: [start, end] };
        const a = this.snap(start, 0.00001);
        const b = this.snap(end, 0.00001);
        if (distance(start, end) < 1e-8) return { mode, geometry: [start, end] };

        // Split both ends in one pass. A waypoint at a junction must reuse its graph node.
        const graph = new Map<string, Arc[]>();
        const connect = (arc: Arc) => {
            if (!graph.has(arc.from)) graph.set(arc.from, []);
            graph.get(arc.from)!.push(arc);
        };
        const nodeId = (snap: Snap) => {
            const trail = this.map.trails[snap.edge];
            if (snap.index === 0) return trail.from;
            if (snap.index === this.lines[snap.edge].length - 1) return trail.to;
            return snap === a ? "#start" : "#end";
        };
        this.lines.forEach((line, edge) => {
            const { from, to, oneWay } = this.map.trails[edge];
            const last = line.length - 1;
            const cuts = [a, b]
                .filter(snap => snap.edge === edge && snap.index > 0 && snap.index < last)
                .sort((x, y) => x.index - y.index)
                .map(snap => ({ ...snap, node: nodeId(snap) }));
            cuts.push({ edge, index: last, point: line[last], node: to });
            let prev = { index: 0, point: line[0], node: from };
            for (const cut of cuts) {
                const middle = line.slice(Math.floor(prev.index) + 1, Math.ceil(cut.index));
                const geometry = [prev.point, ...middle, cut.point];
                const cost = length(geometry);
                connect({ from: prev.node, to: cut.node, geometry, cost });
                if (!oneWay) connect({ from: cut.node, to: prev.node, geometry: [...geometry].reverse(), cost });
                prev = cut;
            }
        });
        return { mode, geometry: shortestPath(graph, nodeId(a), nodeId(b)) };
    }
}
