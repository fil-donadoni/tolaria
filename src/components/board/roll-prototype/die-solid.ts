// PROTOTYPE (throwaway, issue #11680) — the icosahedron with a REAL d20's
// numbering (opposite faces add up to 21). Edge = 1, centred on the origin,
// axes as in CSS: x right, y down, z towards the viewer.
export type V3 = [number, number, number];
/** row-major 3×3 */
export type M3 = [V3, V3, V3];

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];

export interface SolidFace {
    /** the flat triangle's own axes: right, down, outward */
    x: V3;
    y: V3;
    n: V3;
    apex: V3;
}
export const TRI_H = Math.sqrt(3) / 2;
export const INRADIUS = 0.7557613;

// Neighbours of each number on a standard d20.
const NEXT_TO: Record<number, number[]> = {
    1: [7, 13, 19],
    2: [12, 18, 20],
    3: [16, 17, 19],
    4: [11, 14, 18],
    5: [13, 15, 18],
    6: [9, 14, 16],
    7: [1, 15, 17],
    8: [10, 16, 20],
    9: [6, 11, 19],
    10: [8, 12, 17],
    11: [4, 9, 13],
    12: [2, 10, 15],
    13: [1, 5, 11],
    14: [4, 6, 20],
    15: [5, 7, 12],
    16: [3, 6, 8],
    17: [3, 7, 10],
    18: [2, 4, 5],
    19: [1, 3, 9],
    20: [2, 8, 14],
};

function build(): SolidFace[] {
    const phi = (1 + Math.sqrt(5)) / 2;
    const verts: V3[] = [];
    for (const a of [-0.5, 0.5])
        for (const b of [-phi / 2, phi / 2])
            verts.push([0, a, b], [a, b, 0], [b, 0, a]);
    const near = (i: number, j: number) =>
        Math.abs(Math.hypot(...sub(verts[i], verts[j])) - 1) < 0.01;
    const raw: { f: SolidFace; ids: number[] }[] = [];
    for (let i = 0; i < 12; i++)
        for (let j = i + 1; j < 12; j++)
            for (let l = j + 1; l < 12; l++) {
                if (!near(i, j) || !near(j, l) || !near(i, l)) continue;
                const A = verts[i];
                let [B, C] = [verts[j], verts[l]];
                const mid = mul([B[0] + C[0], B[1] + C[1], B[2] + C[2]], 0.5);
                const y = mul(sub(mid, A), 1 / TRI_H);
                if (dot(cross(sub(C, B), y), mid) < 0) [B, C] = [C, B];
                const x = sub(C, B);
                raw.push({
                    f: { x, y, n: cross(x, y), apex: A },
                    ids: [i, j, l],
                });
            }
    const touching = raw.map((a) =>
        raw.flatMap((b, k) =>
            a.ids.filter((v) => b.ids.includes(v)).length === 2 ? [k] : []
        )
    );
    // Walk the faces, matching each one's neighbours to the standard table.
    const num = new Map<number, number>([[0, 20]]);
    const solve = (): boolean => {
        for (const [face, value] of num) {
            const open = touching[face].filter((k) => !num.has(k));
            if (!open.length) continue;
            const used = new Set(num.values());
            for (const v of NEXT_TO[value].filter((w) => !used.has(w))) {
                const ok = touching[open[0]].every(
                    (k) => !num.has(k) || NEXT_TO[v].includes(num.get(k)!)
                );
                if (!ok) continue;
                num.set(open[0], v);
                if (solve()) return true;
                num.delete(open[0]);
            }
            return false;
        }
        return num.size === 20;
    };
    if (!solve()) throw new Error("d20 numbering has no solution");
    const out: SolidFace[] = [];
    raw.forEach((r, k) => (out[num.get(k)! - 1] = r.f));
    return out;
}
/** FACES[n - 1] carries the number n */
export const FACES = build();

export const times = (a: M3, b: M3): M3 =>
    a.map((r) =>
        [0, 1, 2].map((c) => r[0] * b[0][c] + r[1] * b[1][c] + r[2] * b[2][c])
    ) as M3;
export function rot(axis: 0 | 1 | 2, deg: number): M3 {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    if (axis === 0)
        return [
            [1, 0, 0],
            [0, c, -s],
            [0, s, c],
        ];
    if (axis === 1)
        return [
            [c, 0, s],
            [0, 1, 0],
            [-s, 0, c],
        ];
    return [
        [c, -s, 0],
        [s, c, 0],
        [0, 0, 1],
    ];
}
export const apply = (m: M3, v: V3): V3 => [
    dot(m[0], v),
    dot(m[1], v),
    dot(m[2], v),
];
/** The die at rest: `value` up, tipped a little so its sides catch light. */
export function restPose(value: number): M3 {
    const f = FACES[value - 1];
    return times(times(rot(0, 9), rot(1, -8)), [f.x, f.y, f.n]);
}
