import { useEffect, useRef, useState } from "react";
import { useMotionAllowed } from "~/hooks/useMotionAllowed";
import { SEAT_HUE } from "~/lib/board-chrome-v4";
import { createD20Painter, type D20Painter } from "~/lib/d20-shader";
import { D20_THROW_MS, poseAt, type D20Pose } from "~/lib/d20-throw";
import GlassD20Flat from "./glass-d20-flat";

/** How long the winning number takes to light; mirrors `--motion-light`. */
const GLOW_MS = 900;
const MAX_PIXEL_RATIO = 2;

/** A cut-glass d20 in its seat's colour (issue #11681): falls, bounces twice
 *  and lands on `value`; the winner's number then lights. Pure presentation —
 *  the caller owns the clock: `landed` puts the die at rest at once, whatever
 *  the throw was doing. It paints only while something moves. Where WebGL2 is
 *  missing (or `flat`) it is a flat drawing with the same number. */
export default function GlassD20({
    value,
    seat,
    size,
    landed,
    won = false,
    delayMs = 0,
    flat = false,
}: {
    value: number;
    seat: "self" | "opponent";
    /** Side of the square box, px. */
    size: number;
    landed: boolean;
    won?: boolean;
    delayMs?: number;
    flat?: boolean;
}) {
    const motionAllowed = useMotionAllowed();
    const [unsupported, setUnsupported] = useState(false);
    const canvas = useRef<HTMLCanvasElement>(null);
    const body = useRef<HTMLDivElement>(null);
    const shadow = useRef<HTMLDivElement>(null);
    const painter = useRef<D20Painter | null>(null);
    const drawn = !flat && !unsupported;

    useEffect(() => {
        const el = canvas.current;
        if (!drawn || !el) return;
        painter.current = createD20Painter(el, getComputedStyle(el).color);
        if (!painter.current) setUnsupported(true);
        const onLost = () => setUnsupported(true);
        el.addEventListener("webglcontextlost", onLost);
        return () => {
            el.removeEventListener("webglcontextlost", onLost);
            painter.current?.dispose();
            painter.current = null;
        };
    }, [drawn, seat, size]);

    useEffect(() => {
        const show = (pose: D20Pose, glow: number, still: boolean) => {
            if (body.current) {
                body.current.style.transform = `translateY(${-pose.lift * 70}%) scale(${1 - pose.lift * 0.3})`;
                body.current.style.opacity = String(pose.opacity);
            }
            if (shadow.current) {
                shadow.current.style.transform = `scale(${1 + pose.lift})`;
                shadow.current.style.opacity = String(
                    pose.opacity * Math.max(0.12, 1 - pose.lift * 1.6)
                );
            }
            painter.current?.paint({
                turn: pose.turn,
                value,
                glow,
                samples: still ? 3 : pose.spin > 0.1 ? 1 : 2,
            });
        };
        const side = seat === "self" ? 1 : -1;
        const rest = poseAt(D20_THROW_MS, value, side);
        if (landed && (!won || !motionAllowed)) {
            show(rest, won ? 1 : 0, true);
            return;
        }
        // Landed: light the winning number. Otherwise: throw.
        const length = landed ? GLOW_MS : D20_THROW_MS;
        const start = performance.now() + (landed ? 0 : delayMs);
        let frame = 0;
        const tick = (now: number) => {
            const ms = Math.min(length, Math.max(0, now - start));
            const over = ms >= length;
            if (landed) show(rest, ms / length, over);
            else show(poseAt(ms, value, side), 0, over);
            if (!over) frame = requestAnimationFrame(tick);
        };
        tick(performance.now());
        return () => cancelAnimationFrame(frame);
    }, [value, seat, size, landed, won, delayMs, motionAllowed, drawn]);

    const pixels = Math.round(
        size * Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1)
    );
    return (
        <div
            role="img"
            aria-label={`d20: ${value}`}
            className="relative shrink-0"
            style={{ width: size, height: size }}
        >
            <div
                ref={shadow}
                aria-hidden
                className="absolute inset-x-[10%] -bottom-[3%] h-1/5 bg-[radial-gradient(closest-side,rgb(0_0_0/0.95),rgb(0_0_0/0.55)_45%,transparent)]"
            />
            <div ref={body} className="absolute inset-0">
                {drawn ? (
                    <canvas
                        ref={canvas}
                        aria-hidden
                        width={pixels}
                        height={pixels}
                        className="size-full"
                        style={{ color: SEAT_HUE[seat] }}
                    />
                ) : (
                    <GlassD20Flat
                        value={value}
                        landed={landed}
                        won={won}
                        hue={SEAT_HUE[seat]}
                    />
                )}
            </div>
        </div>
    );
}
