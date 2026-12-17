import { multiply, restPose, rotation, type Mat3 } from "./d20-solid";

/** How long one throw lasts; mirrors `--motion-ritual` (`src/index.css`). */
export const D20_THROW_MS = 1700;

export type D20Pose = {
    turn: Mat3;
    /** Height over the table: 1 where the die enters, 0 at rest. */
    lift: number;
    opacity: number;
    /** Spin still to lose: 1 at the start, 0 at rest. */
    spin: number;
};

/** The fall, two bounces, and the tip onto the face. Spin is steady in the air
 *  and is lost at each hit, which is what gives the die weight. */
const HOPS = [
    { from: 0, to: 0.42, height: 1, spin: [1, 0.42] },
    { from: 0.42, to: 0.72, height: 0.2, spin: [0.42, 0.1] },
    { from: 0.72, to: 0.88, height: 0.045, spin: [0.1, 0.02] },
    { from: 0.88, to: 1, height: 0, spin: [0.02, 0] },
] as const;

/** The die `ms` into a throw that ends on `value`; `side` mirrors the spin so
 *  two dice do not tumble in step. */
export function poseAt(ms: number, value: number, side: 1 | -1): D20Pose {
    const t = Math.min(1, Math.max(0, ms / D20_THROW_MS));
    const hop = HOPS.find((h) => t <= h.to) ?? HOPS[3];
    const u = (t - hop.from) / (hop.to - hop.from);
    const falling = hop === HOPS[0];
    const spin = hop.spin[0] + (hop.spin[1] - hop.spin[0]) * u;
    const tumble = multiply(
        multiply(rotation("x", 1260 * spin), rotation("y", side * 860 * spin)),
        rotation("z", side * -540 * spin)
    );
    return {
        turn: multiply(tumble, restPose(value)),
        lift: falling ? 1 - u * u : hop.height * 4 * u * (1 - u),
        opacity: Math.min(1, t / 0.08),
        spin,
    };
}
