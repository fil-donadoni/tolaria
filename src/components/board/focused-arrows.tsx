import type { TargetArrow } from "~/lib/target-arrow-geometry";
import ArrowDefs from "./board-arrow-defs";
import BoardArrowPath from "./board-arrow-path";

const FOCUS_DEF_IDS = {
    head: "focus-arrowhead",
    shadow: "focus-arrow-shadow",
    tail: "focus-arrow-tail",
};

/** The lit arrows of a targeting relationship, redrawn at full strength ABOVE
 *  the board's focus veil (content of a `BoardFocusLayer`, issue #9326). */
export default function FocusedArrows({
    origin,
    arrows,
    viewerId,
}: {
    /** Board-root origin in the viewport: arrows are in board coordinates. */
    origin: { x: number; y: number };
    arrows: readonly TargetArrow[];
    viewerId: string | null | undefined;
}) {
    return (
        <svg
            aria-hidden
            data-testid="board-focus-arrows"
            className="pointer-events-none fixed inset-0 z-modal h-full w-full overflow-visible"
        >
            <ArrowDefs ids={FOCUS_DEF_IDS} />
            <g transform={`translate(${origin.x} ${origin.y})`}>
                {arrows.map((arrow) => (
                    <BoardArrowPath
                        key={arrow.key}
                        arrow={arrow}
                        viewerId={viewerId}
                        strength="emphasized"
                        dimmed={false}
                        dimOpacity={1}
                        ids={FOCUS_DEF_IDS}
                    />
                ))}
            </g>
        </svg>
    );
}
