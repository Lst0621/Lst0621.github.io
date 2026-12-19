import { distance, length, Point } from "../route_planner/map";

// Keep the arrows the same size in screen pixels at every zoom level.
export function directionArrowPath(lines: Point[][], scale: number): string {
    const paths: string[] = [];
    for (const line of lines) {
        const total = length(line);
        const pixels = total * scale;
        if (pixels < 30) continue;

        // Space the arrows evenly along each run, with a margin at both ends.
        const count = Math.max(1, Math.round(pixels / 90));
        const spacing = total / count;
        let target = spacing / 2;
        let traveled = 0;
        for (let i = 1; i < line.length; i++) {
            const a = line[i - 1], b = line[i];
            const segment = distance(a, b);
            if (!segment) continue;
            const dx = (b[0] - a[0]) / segment, dy = (b[1] - a[1]) / segment;
            while (target <= traveled + segment && target < total) {
                const x = a[0] + (target - traveled) * dx;
                const y = a[1] + (target - traveled) * dy;
                // A local forward and perpendicular basis follows travel direction.
                const point = (forward: number, side: number) => [
                    x + (forward * dx - side * dy) / scale,
                    y + (forward * dy + side * dx) / scale
                ].map(value => value.toFixed(3)).join(",");
                paths.push(`M${point(7, 0)}L${point(-5, -5)}L${point(-2, 0)}L${point(-5, 5)}Z`);
                target += spacing;
            }
            traveled += segment;
        }
    }
    return paths.join("");
}
