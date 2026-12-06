import { turnLightSide } from "~/lib/board-chrome-v4";

/** One half's soft light: a low ivory wash from the table edge. Both halves
 *  stay mounted and only their opacity moves, so the turn passing is a
 *  cross-fade on the `--motion-light` token — which collapses to 1ms under
 *  reduced motion (OS query or the Settings choice), i.e. an instant switch.
 *  No backdrop blur, no filter: a plain gradient, cheap on a modest machine. */
const HALF_CLASS = "absolute inset-x-0 h-1/2 pointer-events-none";

function halfStyle(edge: "top" | "bottom", lit: boolean) {
    return {
        [edge]: 0,
        opacity: lit ? 1 : 0,
        transition: "opacity var(--motion-light) var(--motion-ease-standard)",
        background: `radial-gradient(ellipse 70% 90% at 50% ${
            edge === "top" ? "0%" : "100%"
        }, color-mix(in oklab, var(--color-text-primary) 9%, transparent) 0%, transparent 75%)`,
    } as const;
}

/** The turn light (PRD #11670, issue #11673): marks the side of the table whose
 *  turn it is. Absolutely positioned and inert to pointer events, so it costs
 *  no band any height and steals no tap; mounted right after the mid line so it
 *  paints under every card. Presentational: the caller passes the projected
 *  `activePlayerId` and the viewer's id. */
export default function BoardTurnLight({
    activePlayerId,
    viewerId,
}: {
    activePlayerId: string;
    viewerId: string;
}) {
    const side = turnLightSide(activePlayerId, viewerId);
    return (
        <div
            data-board-turn-light={side ?? "none"}
            aria-hidden
            className="pointer-events-none absolute inset-0"
        >
            <div
                data-turn-light-half="opponent"
                className={HALF_CLASS}
                style={halfStyle("top", side === "opponent")}
            />
            <div
                data-turn-light-half="viewer"
                className={HALF_CLASS}
                style={halfStyle("bottom", side === "viewer")}
            />
        </div>
    );
}
