import { directionArrowPath } from "../arrows";

test("route arrows follow the order of the recorded points", () => {
    const forward = directionArrowPath([[[0, 0], [90, 0]]], 1);
    const backward = directionArrowPath([[[90, 0], [0, 0]]], 1);
    expect(forward).toBe("M52.000,0.000L40.000,-5.000L43.000,0.000L40.000,5.000Z");
    expect(backward).toBe("M38.000,0.000L50.000,5.000L47.000,0.000L50.000,-5.000Z");
});

test("arrows are spread along each visible run and never bridge a track gap", () => {
    const d = directionArrowPath([[[0, 0], [0, 0], [18, 0], [90, 0]], [[500, 10], [500, 100]]], 1);
    expect(d.match(/M[^L]+/g)).toEqual(["M52.000,0.000", "M500.000,62.000"]);
});

test("zoom controls the spacing and map-unit dimensions of the arrows", () => {
    const d = directionArrowPath([[[0, 0], [90, 0]]], 2);
    expect(d).toBe("M26.000,0.000L20.000,-2.500L21.500,0.000L20.000,2.500Z" +
        "M71.000,0.000L65.000,-2.500L66.500,0.000L65.000,2.500Z");
    expect(directionArrowPath([[[0, 0], [4, 0]]], 1)).toBe("");
    expect(directionArrowPath([], 1)).toBe("");
});
