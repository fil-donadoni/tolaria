import {
    ARROW_HUE_STRONG,
    ARROW_HUES,
    arrowMarkerId,
    type ArrowDefIds,
} from "~/lib/board-arrow-style";

/** The shared `<defs>` an arrow `<g>` references: one arrowhead and one origin
 *  socket per hue, and the drop shadow. */
export default function ArrowDefs({ ids }: { ids: ArrowDefIds }) {
    return (
        <defs>
            {ARROW_HUES.map((hue) => (
                <marker
                    key={`head-${hue}`}
                    id={arrowMarkerId(ids.head, hue)}
                    markerWidth="12"
                    markerHeight="12"
                    refX="7"
                    refY="5"
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                >
                    <path
                        d="M0,0.5 L10.5,5 L0,9.5 Q3.6,5 0,0.5 Z"
                        fill={ARROW_HUE_STRONG[hue]}
                    />
                </marker>
            ))}
            {/* Issue #9500 — origin socket — a ring with a dark core where the
                arrow leaves its source, so a wire reads as FROM this card, not
                just TO its target. */}
            {ARROW_HUES.map((hue) => (
                <marker
                    key={`tail-${hue}`}
                    id={arrowMarkerId(ids.tail, hue)}
                    markerWidth="16"
                    markerHeight="16"
                    refX="8"
                    refY="8"
                    orient="auto"
                    markerUnits="userSpaceOnUse"
                >
                    <circle
                        cx="8"
                        cy="8"
                        r="5.5"
                        fill="#111"
                        stroke={ARROW_HUE_STRONG[hue]}
                        strokeWidth="2.2"
                    />
                    <circle cx="8" cy="8" r="2" fill={ARROW_HUE_STRONG[hue]} />
                </marker>
            ))}
            <filter
                id={ids.shadow}
                x="-20%"
                y="-20%"
                width="140%"
                height="140%"
            >
                <feDropShadow
                    dx="0"
                    dy="1"
                    stdDeviation="1.6"
                    floodColor="#000"
                    floodOpacity="0.4"
                />
            </filter>
        </defs>
    );
}
