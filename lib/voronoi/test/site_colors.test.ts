import { getColor, recolorSites, rgbToCss } from "../site_colors";

type Edge = [number, number];

function graph(n: number, edges: Edge[]): Map<number, Set<number>> {
    const adjacency = new Map<number, Set<number>>();
    for (let i = 0; i < n; i++) {
        adjacency.set(i, new Set());
    }
    for (const [a, b] of edges) {
        adjacency.get(a)!.add(b);
        adjacency.get(b)!.add(a);
    }
    return adjacency;
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const rendered = (idx: number): string => rgbToCss(getColor(idx));

/** Small deterministic PRNG so failures are reproducible. */
function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

describe("recolorSites", () => {
    test("a removal only recolours one site of the new clash", () => {
        // A=0, B=1, C=2. B already touched C; now A touches B.
        const colors = recolorSites(range(3), graph(3, [[0, 1], [1, 2]]), new Map([[0, 0], [1, 0], [2, 1]]));
        expect([...colors]).toEqual([[0, 1], [1, 0], [2, 1]]);
    });

    test("a new site leaves existing colours alone", () => {
        const previous = new Map([[0, 2], [1, 0], [2, 1]]);
        const colors = recolorSites(range(4), graph(4, [[0, 1], [1, 2], [3, 0], [3, 1], [3, 2]]), previous);
        expect([0, 1, 2].map((id) => colors.get(id))).toEqual([2, 0, 1]);
        expect(colors.get(3)).toBe(3);
    });

    test("drops colours of removed sites", () => {
        expect([...recolorSites([5], new Map(), new Map([[4, 0], [5, 3]]))]).toEqual([[5, 3]]);
    });

    test("random graphs: no rendered clash, and only clashing sites change", () => {
        const random = mulberry32(1);
        for (let trial = 0; trial < 2000; trial++) {
            const n = 10;
            const edges: Edge[] = [];
            for (let i = 0; i < n; i++) {
                for (let j = 0; j < i; j++) {
                    if (random() < 0.3) edges.push([i, j]);
                }
            }
            const adjacency = graph(n, edges);
            const previous = new Map<number, number>();
            for (let i = 0; i < n; i++) {
                if (random() < 0.9) previous.set(i, Math.floor(random() * 4));
            }
            const colors = recolorSites(range(n), adjacency, previous);
            for (const [a, b] of edges) {
                expect(rendered(colors.get(a)!)).not.toBe(rendered(colors.get(b)!));
            }
            for (const [id, color] of previous) {
                const clashed = [...adjacency.get(id)!].some((k) => previous.get(k) === color);
                if (!clashed) {
                    expect(colors.get(id)).toBe(color);
                }
            }
        }
    });
});

describe("palette exhaustion", () => {
    test("a site whose neighbours use the whole palette renders differently", () => {
        const neighbours = range(24);
        const newSite = 24;
        const colors = recolorSites(
            range(25),
            graph(25, neighbours.map((id): Edge => [id, newSite])),
            new Map(neighbours.map((id) => [id, id])),
        );
        expect(colors.get(newSite)).toBe(24);
        const neighbourColors = neighbours.map((id) => rendered(colors.get(id)!));
        expect(neighbourColors).not.toContain(rendered(colors.get(newSite)!));
    });

    test("indices 0-1018 all render differently", () => {
        expect(new Set(range(1019).map(rendered)).size).toBe(1019);
    });
});
