// PROTOTYPE (throwaway, issue #11680) — one throw for every rich die: it falls,
// bounces twice and tips onto its face. Spin is steady in the air and is lost
// at each hit, which is what makes it read as an object with weight.
import { useEffect, useRef } from "react";
import { restPose, rot, times, type M3 } from "./die-solid";

export const THROW_MS = 1700;
export interface Pose {
    turn: M3;
    /** height above the table, 0 = resting; 1 = where it enters */
    lift: number;
    opacity: number;
}
// [start, end, peak height, spin left at start, spin left at end]
const HOPS = [
    [0, 0.42, 1, 1, 0.42],
    [0.42, 0.72, 0.2, 0.42, 0.1],
    [0.72, 0.88, 0.045, 0.1, 0.02],
    [0.88, 1, 0, 0.02, 0],
] as const;

export function poseAt(ms: number, value: number, side: 1 | -1): Pose {
    const t = Math.min(1, Math.max(0, ms / THROW_MS));
    const hop = HOPS.find((h) => t <= h[1]) ?? HOPS[3];
    const u = (t - hop[0]) / (hop[1] - hop[0]);
    const lift = hop === HOPS[0] ? 1 - u * u : hop[2] * 4 * u * (1 - u);
    const spin = hop[3] + (hop[4] - hop[3]) * u;
    const turn = times(
        times(rot(0, 1260 * spin), rot(1, side * 860 * spin)),
        times(rot(2, side * -540 * spin), restPose(value))
    );
    return { turn, lift, opacity: Math.min(1, t / 0.08) };
}

const calm = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface ThrowArgs {
    value: number;
    side: 1 | -1;
    delay: number;
    /** skip to the rest pose (tap to skip, reduced motion) */
    landed: boolean;
    lit: boolean;
    paint: (pose: Pose, glow: number) => void;
}
/** Runs the throw, then `glow` 0→1 when the die wins; idle once settled. */
export function useThrow(a: ThrowArgs) {
    const args = useRef(a);
    useEffect(() => {
        args.current = a;
    });
    const start = useRef<number | null>(null);
    const glow = useRef(0);
    const { value, landed, lit } = a;
    useEffect(() => {
        start.current = null;
    }, [value]);
    useEffect(() => {
        let raf = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const p = args.current;
            start.current ??= now + p.delay;
            const still = p.landed || calm();
            const ms = still ? THROW_MS : now - start.current;
            const goal = p.lit && ms >= THROW_MS ? 1 : 0;
            const step = calm() ? 1 : (now - last) / 450;
            last = now;
            glow.current +=
                Math.sign(goal - glow.current) *
                Math.min(step, Math.abs(goal - glow.current));
            p.paint(poseAt(ms, p.value, p.side), glow.current);
            if (ms < THROW_MS || glow.current !== (p.lit ? 1 : 0))
                raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value, landed, lit]);
}

/** Puts the body and its contact shadow where the pose says. */
export function moveFrame(
    body: HTMLDivElement | null,
    shadow: HTMLDivElement | null,
    p: Pose,
    box: number
) {
    if (body) {
        body.style.transform = `translateY(${-p.lift * box * 1.5}px) scale(${1 - p.lift * 0.22})`;
        body.style.opacity = String(p.opacity);
    }
    if (shadow) {
        shadow.style.transform = `translateX(-50%) scale(${1 + p.lift * 0.9})`;
        shadow.style.opacity = String(
            p.opacity * Math.max(0.12, 1 - p.lift * 1.6)
        );
    }
}
