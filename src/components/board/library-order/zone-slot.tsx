import { SLOT_SPRING } from "~/lib/board-motion";

/** An empty zone of the arrange strip, drawn as a place to put a card (issue
 *  #15260). A detached zone already has its own dashed box. */
export default function ZoneSlot({
    left,
    top,
    width,
    height,
    hidden,
    side,
}: {
    left: number;
    top: number;
    width: number;
    height: number;
    /** How much of it the library covers. */
    hidden: number;
    /** Which side of the library it is on. */
    side: "left" | "right";
}) {
    return (
        <div
            aria-hidden
            className={`pointer-events-none absolute flex items-center justify-center text-center type-secondary text-text-muted ${hidden > 0 ? "card-corner border-2 border-dashed border-border-strong bg-surface-base/60" : ""}`}
            style={{
                left,
                transition: `left ${SLOT_SPRING.cssDuration} ${SLOT_SPRING.cssEasing}`,
                top,
                width,
                height,
                paddingLeft: side === "right" ? hidden : 0,
                paddingRight: side === "left" ? hidden : 0,
            }}
        >
            {width >= 110 && (
                <span className="px-2">Click a card or drag it here</span>
            )}
        </div>
    );
}
