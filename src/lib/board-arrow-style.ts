/** What a board arrow says, told by its LINE STYLE so it never depends on hue
 *  (PRD #11670 story 61):
 *  - `attack` — attacker → its attack target (CR 508.1a/b);
 *  - `block` — blocker → the attacker it blocks (CR 509.1a);
 *  - `target` — stack object → its target (CR 601.2c), and a Manual Mode
 *    pointer. */
export type ArrowKind = "attack" | "block" | "target";

/** The signal role an arrow's colour carries. */
export type ArrowHue = "self" | "opponent" | "target";

export const ARROW_HUES: readonly ArrowHue[] = ["self", "opponent", "target"];

export type ArrowPaint = {
    hue: ArrowHue;
    /** CSS colour of the line and its aura. */
    color: string;
    /** `stroke-dasharray`; absent = an unbroken line. */
    dash?: string;
    /** The origin socket (issue #9500): a combat arrow shows where it leaves. */
    socket: boolean;
};

/** Line and aura colour per hue. */
const HUE_COLOR: Record<ArrowHue, string> = {
    self: "var(--color-signal-self)",
    opponent: "var(--color-signal-opponent)",
    target: "var(--color-signal-target)",
};

/** Hairline, arrowhead and socket colour per hue. */
export const ARROW_HUE_STRONG: Record<ArrowHue, string> = {
    self: "var(--color-signal-self-strong)",
    opponent: "var(--color-signal-opponent-strong)",
    target: "var(--color-signal-target-strong)",
};

/** Attack solid, block dashed, target dotted (round caps on near-zero dashes):
 *  the owner's verdict on issue #11687. */
const KIND_DASH: Record<ArrowKind, string | undefined> = {
    attack: undefined,
    block: "9 6",
    target: "0.1 6",
};

/** An arrow's whole look from who DECIDED it, who is VIEWING and its kind
 *  (issue #11688): mine green, the opponent's rose, a target violet whoever
 *  chose it. An unknown decider never reads as the viewer's own. */
export function arrowPaint(
    kind: ArrowKind,
    deciderId: string | null | undefined,
    viewerId: string | null | undefined
): ArrowPaint {
    const hue: ArrowHue =
        kind === "target"
            ? "target"
            : deciderId && deciderId === viewerId
              ? "self"
              : "opponent";
    return {
        hue,
        color: HUE_COLOR[hue],
        dash: KIND_DASH[kind],
        socket: kind !== "target",
    };
}

/** The ids of one SVG's `<defs>`. Every layer that draws arrows owns its own
 *  defs, so no id is duplicated in the document. `head` and `tail` are
 *  prefixes: a marker cannot take its path's colour, so there is one per
 *  {@link ArrowHue} ({@link arrowMarkerId}). */
export type ArrowDefIds = {
    head: string;
    /** Issue #9500 — the origin socket at the arrow's start. */
    tail: string;
    shadow: string;
};

/** Id of one hue's marker under a `head` / `tail` prefix. */
export function arrowMarkerId(prefix: string, hue: ArrowHue): string {
    return `${prefix}-${hue}`;
}

/** How strongly one arrow is drawn: `normal` at rest, `emphasized` as part of
 *  the hovered relationship. */
export type ArrowStrength = "normal" | "emphasized";
