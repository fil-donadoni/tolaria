import type { TargetArrow } from "~/lib/target-arrow-geometry";
import {
    ARROW_ACCENT,
    ARROW_STRONG,
    type ArrowDefIds,
    type ArrowStrength,
} from "~/lib/board-arrow-style";
import { useArrowProtoPaint } from "./fx-prototype/use-arrow-proto-paint";
import { protoMarkerId } from "./fx-prototype/arrow-proto-paint";

/** Resting opacity of a quiet arrow. */
const QUIET_OPACITY = 0.4;

/** One metallic-gold arrow (`<g>` of aura + gradient core + hairline). */
export default function BoardArrowPath({
    arrow,
    strength,
    dimmed,
    dimOpacity,
    ids,
}: {
    arrow: TargetArrow;
    strength: ArrowStrength;
    /** Outside the hovered relationship. */
    dimmed: boolean;
    dimOpacity: number;
    ids: ArrowDefIds;
}) {
    // PROTOTYPE (issue #11687) — `?arrows=A|B` colours the arrow by its
    // decider and kind; null = today's gold.
    const paint = useArrowProtoPaint(arrow);
    const emphasized = strength === "emphasized";
    // A quiet thread (issue #9326) would hide the very style being judged:
    // under the prototype a target arrow rests at `normal`, reported.
    const quiet = strength === "quiet" && !paint;
    const aura = paint?.color ?? ARROW_ACCENT;
    const core = paint?.color ?? `url(#${ids.grad})`;
    const hair = paint?.strong ?? ARROW_STRONG;
    const head = paint
        ? `url(#${protoMarkerId(ids.head, paint.hue, paint.end)})`
        : `url(#${ids.head})`;
    const tail = paint
        ? paint.socket
            ? `url(#${protoMarkerId(ids.head, paint.hue, "socket")})`
            : undefined
        : ids.tail && arrow.kind === "combat"
          ? `url(#${ids.tail})`
          : undefined;
    return (
        <g
            opacity={dimmed ? dimOpacity : quiet ? QUIET_OPACITY : 1}
            style={{ transition: "opacity 140ms ease" }}
            filter={quiet ? undefined : `url(#${ids.shadow})`}
        >
            {/* Soft gold aura (no dark channel, no heavy glow) — dropped at
                rest for a quiet arrow, which is a thread, not a wire. */}
            {!quiet && !paint?.dash && (
                <path
                    d={arrow.path}
                    fill="none"
                    stroke={aura}
                    strokeWidth={emphasized ? 9 : 6}
                    strokeLinecap="round"
                    opacity={emphasized ? 0.32 : 0.18}
                />
            )}
            {/* Gradient core + arrowhead — the body of the wire. */}
            <path
                data-arrow-key={arrow.key}
                data-arrow-kind={arrow.kind}
                data-arrow-strength={dimmed ? "dimmed" : strength}
                d={arrow.path}
                fill="none"
                stroke={core}
                strokeDasharray={paint?.dash}
                strokeWidth={emphasized ? 3.4 : quiet ? 1.2 : 2.4}
                strokeLinecap="round"
                markerEnd={head}
                markerStart={tail}
            />
            {/* Bright hairline highlight along the top — gives the filament
                its metallic catch-light. */}
            {!quiet && (
                <path
                    d={arrow.path}
                    fill="none"
                    stroke={hair}
                    strokeDasharray={paint?.dash}
                    strokeWidth={emphasized ? 1.1 : 0.8}
                    strokeLinecap="round"
                    opacity={0.9}
                />
            )}
        </g>
    );
}
