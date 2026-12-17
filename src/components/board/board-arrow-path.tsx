import type { TargetArrow } from "~/lib/target-arrow-geometry";
import {
    ARROW_HUE_STRONG,
    arrowMarkerId,
    arrowPaint,
    type ArrowDefIds,
    type ArrowStrength,
} from "~/lib/board-arrow-style";

/** One arrow (`<g>` of aura + core + hairline), coloured by who decided it and
 *  styled by its kind ({@link arrowPaint}, issue #11688). */
export default function BoardArrowPath({
    arrow,
    viewerId,
    strength,
    dimmed,
    dimOpacity,
    ids,
}: {
    arrow: TargetArrow;
    /** The seat looking at the board: its own arrows read green. */
    viewerId: string | null | undefined;
    strength: ArrowStrength;
    /** Outside the hovered relationship. */
    dimmed: boolean;
    dimOpacity: number;
    ids: ArrowDefIds;
}) {
    const emphasized = strength === "emphasized";
    const paint = arrowPaint(arrow.kind, arrow.deciderId, viewerId);
    return (
        <g
            opacity={dimmed ? dimOpacity : 1}
            style={{ transition: "opacity 140ms ease" }}
            filter={`url(#${ids.shadow})`}
        >
            {/* Soft aura under an unbroken line only: behind a dashed or dotted
                one it would fill the gaps that tell the kinds apart. */}
            {!paint.dash && (
                <path
                    d={arrow.path}
                    fill="none"
                    stroke={paint.color}
                    strokeWidth={emphasized ? 9 : 6}
                    strokeLinecap="round"
                    opacity={emphasized ? 0.32 : 0.18}
                />
            )}
            {/* Core + arrowhead — the body of the wire. */}
            <path
                data-arrow-key={arrow.key}
                data-arrow-kind={arrow.kind}
                data-arrow-hue={paint.hue}
                data-arrow-strength={dimmed ? "dimmed" : strength}
                d={arrow.path}
                fill="none"
                stroke={paint.color}
                strokeDasharray={paint.dash}
                strokeWidth={emphasized ? 3.4 : 2.4}
                strokeLinecap="round"
                markerEnd={`url(#${arrowMarkerId(ids.head, paint.hue)})`}
                markerStart={
                    paint.socket
                        ? `url(#${arrowMarkerId(ids.tail, paint.hue)})`
                        : undefined
                }
            />
            {/* Bright hairline highlight along the top — the catch-light. */}
            <path
                d={arrow.path}
                fill="none"
                stroke={ARROW_HUE_STRONG[paint.hue]}
                strokeDasharray={paint.dash}
                strokeWidth={emphasized ? 1.1 : 0.8}
                strokeLinecap="round"
                opacity={0.9}
            />
        </g>
    );
}
