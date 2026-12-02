// PROTOTYPE (throwaway) — icosahedron faces as CSS matrix3d transforms.
type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];

export interface D20Face {
    /** places the flat triangle (box w × h, origin top-left) in 3D */
    place: string;
    /** rotates the whole die so this face looks at the viewer, upright */
    show: string;
    /** fixed shade so neighbouring faces read apart */
    shade: number;
}

export function d20Faces(edge: number): { faces: D20Face[]; h: number } {
    const phi = (1 + Math.sqrt(5)) / 2;
    const k = edge / 2;
    const verts: V[] = [];
    for (const a of [-1, 1])
        for (const b of [-phi, phi]) {
            verts.push([0, a * k, b * k], [a * k, b * k, 0], [b * k, 0, a * k]);
        }
    const near = (i: number, j: number) =>
        Math.abs(Math.hypot(...sub(verts[i], verts[j])) - edge) < 0.01;
    const h = (edge * Math.sqrt(3)) / 2;
    const faces: D20Face[] = [];
    for (let i = 0; i < 12; i++)
        for (let j = i + 1; j < 12; j++)
            for (let l = j + 1; l < 12; l++) {
                if (!near(i, j) || !near(j, l) || !near(i, l)) continue;
                const A = verts[i];
                let B = verts[j];
                let C = verts[l];
                const x0 = mul(sub(C, B), 1 / edge);
                const mid = mul(add(B, C), 0.5);
                const y = mul(sub(mid, A), 1 / h);
                // outward normal must be x × y (CSS axes: x right, y down)
                if (dot(cross(x0, y), add(add(A, B), C)) < 0) [B, C] = [C, B];
                const x = mul(sub(C, B), 1 / edge);
                const n = cross(x, y);
                const o = sub(A, mul(x, edge / 2));
                const f = (v: number) => v.toFixed(4);
                faces.push({
                    place: `matrix3d(${[...x, 0, ...y, 0, ...n, 0, ...o, 1].map(f).join(",")})`,
                    show: `matrix3d(${[x[0], y[0], n[0], 0, x[1], y[1], n[1], 0, x[2], y[2], n[2], 0, 0, 0, 0, 1].map(f).join(",")})`,
                    shade: 0.78 + ((faces.length * 7) % 10) * 0.022,
                });
            }
    return { faces, h };
}
