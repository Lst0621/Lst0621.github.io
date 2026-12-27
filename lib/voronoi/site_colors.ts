/** Cell colouring for the Voronoi page. No DOM access, so it can be unit tested. */

export type RgbColor = { r: number; g: number; b: number };

const PALETTE: RgbColor[] = [
    { r: 181, g: 137, b: 0 },
    { r: 203, g: 75, b: 22 },
    { r: 220, g: 50, b: 47 },
    { r: 211, g: 54, b: 130 },
    { r: 108, g: 113, b: 196 },
    { r: 38, g: 139, b: 210 },
    { r: 42, g: 161, b: 152 },
    { r: 133, g: 153, b: 0 },
    { r: 147, g: 161, b: 161 },
    { r: 101, g: 123, b: 131 },
    { r: 88, g: 110, b: 117 },
    { r: 7, g: 54, b: 66 },
    { r: 238, g: 232, b: 213 },
    { r: 253, g: 246, b: 227 },
    { r: 194, g: 210, b: 212 },
    { r: 225, g: 232, b: 214 },
    { r: 217, g: 196, b: 166 },
    { r: 239, g: 210, b: 136 },
    { r: 214, g: 181, b: 133 },
    { r: 203, g: 158, b: 123 },
    { r: 190, g: 174, b: 212 },
    { r: 190, g: 203, b: 210 },
    { r: 181, g: 191, b: 175 },
    { r: 208, g: 216, b: 184 },
];

function hslToRgb(h: number, s: number, l: number): RgbColor {
    const hue = ((h % 360) + 360) % 360;
    const sat = s / 100;
    const light = l / 100;

    const chroma = (1 - Math.abs(2 * light - 1)) * sat;
    const x = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
    const match = light - chroma / 2;

    let r1 = 0;
    let g1 = 0;
    let b1 = 0;

    switch (Math.floor(hue / 60)) {
        case 0:
            r1 = chroma;
            g1 = x;
            break;
        case 1:
            r1 = x;
            g1 = chroma;
            break;
        case 2:
            g1 = chroma;
            b1 = x;
            break;
        case 3:
            g1 = x;
            b1 = chroma;
            break;
        case 4:
            r1 = x;
            b1 = chroma;
            break;
        default:
            r1 = chroma;
            b1 = x;
    }

    return {
        r: Math.round((r1 + match) * 255),
        g: Math.round((g1 + match) * 255),
        b: Math.round((b1 + match) * 255),
    };
}

const GENERATED_HUE_STEP = 137.508;
const GENERATED_SATURATION = 65;
const GENERATED_LIGHTNESS = [45, 60, 75];

/**
 * Colour for a colour index. Past the fixed palette, colours are generated
 * instead of wrapping. Indices 0-1018 all render differently; the first repeat
 * is 1019. A site only gets index i when it has at least i neighbours.
 */
export function getColor(idx: number): RgbColor {
    if (idx < PALETTE.length) {
        return PALETTE[idx];
    }
    const extra = idx - PALETTE.length;
    return hslToRgb(
        extra * GENERATED_HUE_STEP,
        GENERATED_SATURATION,
        GENERATED_LIGHTNESS[extra % GENERATED_LIGHTNESS.length],
    );
}

export function rgbToCss(color: RgbColor): string {
    return `rgb(${color.r} ${color.g} ${color.b})`;
}

/**
 * Assign colour indices so that no two neighbours share one, changing as few
 * existing colours as possible: a site keeps its previous colour unless a
 * neighbour currently has the same one.
 *
 * One pass is enough. A visited site differs from all its neighbours, and
 * later changes avoid every neighbour's current colour.
 */
export function recolorSites(
    siteIds: readonly number[],
    adjacency: ReadonlyMap<number, ReadonlySet<number>>,
    previousColors: ReadonlyMap<number, number>,
): Map<number, number> {
    const result = new Map<number, number>();
    for (const id of siteIds) {
        const previous = previousColors.get(id);
        if (previous !== undefined) {
            result.set(id, previous);
        }
    }

    for (const id of siteIds) {
        const used = new Set<number>();
        for (const neighborId of adjacency.get(id) ?? []) {
            const color = result.get(neighborId);
            if (color !== undefined) {
                used.add(color);
            }
        }
        const current = result.get(id);
        if (current !== undefined && !used.has(current)) {
            continue;
        }
        let chosen = 0;
        while (used.has(chosen)) {
            chosen++;
        }
        result.set(id, chosen);
    }
    return result;
}
