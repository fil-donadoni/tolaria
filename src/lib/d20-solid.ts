/** The twenty-sided die as geometry (issue #11681): an icosahedron of edge 1
 *  centred on the origin, numbered like a real d20 — opposite faces add up to
 *  21. Axes as in CSS: x right, y down, z towards the viewer. */

export type Vec3 = readonly [number, number, number];
/** Rows. */
export type Mat3 = readonly [Vec3, Vec3, Vec3];

export type D20Face = {
    /** The face's own right, down and outward directions. */
    x: Vec3;
    y: Vec3;
    n: Vec3;
};

const HALF_PHI = (1 + Math.sqrt(5)) / 4;
/** Centre of the die to the centre of a face. */
export const D20_INRADIUS = 0.7557613;

const VERTICES: readonly Vec3[] = [-0.5, 0.5].flatMap((a) =>
    [-HALF_PHI, HALF_PHI].flatMap((b): Vec3[] => [
        [0, a, b],
        [a, b, 0],
        [b, 0, a],
    ])
);

/** For each number from 1: the vertices above, left of and right of it. */
const CORNERS: readonly (readonly [number, number, number])[] = [
    [9, 10, 11],
    [0, 1, 7],
    [4, 6, 10],
    [1, 8, 3],
    [3, 11, 7],
    [2, 4, 8],
    [5, 11, 10],
    [0, 6, 2],
    [4, 9, 8],
    [0, 5, 6],
    [3, 8, 9],
    [0, 7, 5],
    [3, 9, 11],
    [1, 2, 8],
    [5, 7, 11],
    [2, 6, 4],
    [5, 10, 6],
    [1, 3, 7],
    [4, 10, 9],
    [0, 2, 1],
];

export const dot = (a: Vec3, b: Vec3): number =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
function unit(v: Vec3): Vec3 {
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
}

/** `D20_FACES[n - 1]` carries the number n. */
export const D20_FACES: readonly D20Face[] = CORNERS.map(
    ([top, left, right]) => {
        const [a, b, c] = [VERTICES[top], VERTICES[left], VERTICES[right]];
        const x = unit(sub(c, b));
        const middle: Vec3 = [
            (b[0] + c[0]) / 2,
            (b[1] + c[1]) / 2,
            (b[2] + c[2]) / 2,
        ];
        const y = unit(sub(middle, a));
        return { x, y, n: cross(x, y) };
    }
);

export function multiply(a: Mat3, b: Mat3): Mat3 {
    const row = (r: Vec3): Vec3 => [
        r[0] * b[0][0] + r[1] * b[1][0] + r[2] * b[2][0],
        r[0] * b[0][1] + r[1] * b[1][1] + r[2] * b[2][1],
        r[0] * b[0][2] + r[1] * b[1][2] + r[2] * b[2][2],
    ];
    return [row(a[0]), row(a[1]), row(a[2])];
}

export function rotation(axis: "x" | "y" | "z", degrees: number): Mat3 {
    const c = Math.cos((degrees * Math.PI) / 180);
    const s = Math.sin((degrees * Math.PI) / 180);
    switch (axis) {
        case "x":
            return [
                [1, 0, 0],
                [0, c, -s],
                [0, s, c],
            ];
        case "y":
            return [
                [c, 0, s],
                [0, 1, 0],
                [-s, 0, c],
            ];
        case "z":
            return [
                [c, -s, 0],
                [s, c, 0],
                [0, 0, 1],
            ];
    }
}

/** The die at rest with `value` facing the viewer, upright, tipped a little so
 *  its sides catch the light. */
export function restPose(value: number): Mat3 {
    const { x, y, n } = D20_FACES[value - 1];
    return multiply(multiply(rotation("x", 9), rotation("y", -8)), [x, y, n]);
}
