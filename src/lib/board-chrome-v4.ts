import type { Combat } from "~/types/game";

/** Identity v4 board-chrome recipes (ADR 0103, issue #2727).
 *
 *  ADR 0103 §1/§3/§5 make the board's chrome quiet — graphite ground, hairline
 *  edges, monochrome ivory for the one primary action, Geist display for names
 *  and numbers — so that card art and the game-state signal hues carry every
 *  bit of colour on screen. The recipes below are the SHARED spelling of that
 *  register for the board surfaces (plaques, piles, controller, stack panel,
 *  targeting prompt), so a chip on the phone bar and a chip in the stack panel
 *  are the same chip rather than two near-misses.
 *
 *  **Class strings, deliberately.** They are literal Tailwind class text so the
 *  JIT scanner can see them (it greps source text and cannot evaluate a
 *  template), which is the same contract `portrait-board-bands.ts` /
 *  `landscape-board-bands.ts` already rely on for their band classes. Nothing
 *  here sets a WIDTH or a HEIGHT that a band budget reads: ADR 0101's bands are
 *  the contract and the skin fits inside them.
 *
 *  This module is NOT a component and holds no React: it is imported by board
 *  chrome the way `controller-action-tone.ts` is. */

/** The v4 eyebrow: uppercase, 10px, .16em tracking, muted (ADR 0103 §4). The
 *  small label ABOVE a display-face value — "Turn 6" over the phase name, a zone
 *  name over its count. Never monospace (the mono eyebrow is phase.rs's dev-dashboard signature, §4). */
export const V4_EYEBROW =
    "text-[10px] font-semibold uppercase leading-none tracking-[0.16em] text-text-muted";

/** The same eyebrow one rung quieter, for a label that must not compete with
 *  the value beside it (the stack panel's kind label, the phase-list heads). */
export const V4_EYEBROW_FAINT =
    "text-[9px] font-semibold uppercase leading-none tracking-[0.16em] text-text-disabled";

/** A hairline plate: 1px ivory/12 edge, the panel corner, a translucent
 *  graphite fill that composites over whatever board art sits behind it
 *  (ADR 0103 §5 — hairline + material, never a corner bracket). The board's
 *  floating chrome (plaques, the controller pod, the phone bar cells) is this
 *  plate; a genuine PANEL — the stack, the phase list, the targeting prompt —
 *  uses the shared `Panel` primitive instead, which carries the grain. */
export const V4_PLATE =
    "rounded-[var(--panel-radius)] border border-[var(--hairline)] bg-surface/85 backdrop-blur-md inset-shadow-bevel";

/** A quiet informational chip — hairline edge, muted label. The neutral
 *  sibling of the seat-coloured `signal-self` / `signal-opponent` chips the
 *  stack rows use, which keep their hues because they carry meaning (§3). */
export const V4_CHIP =
    "inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--hairline-strong)] px-2 py-0.5 text-[10px] font-semibold leading-none text-text-muted";

/** The ZONE-CTA plate: the one primary action a zone tile may offer — Cast
 *  from exile, Play from the graveyard / library top, Flashback, Activate,
 *  Summon a companion, Turn face up. ADR 0103 §3 gives the primary action the
 *  monochrome ivory plate, and its foreground is `surface-base` graphite, the
 *  SAME on-ivory pairing `hand-card-confirm-pill` already
 *  use.
 *
 *  Extracted on the eighth copy (issue #3280). All eight buttons carried the
 *  identical hand-typed string with a pre-v4 `text-white` on it: ADR 0103
 *  retired `accent-strong` as a "brighter accent" and re-derived it off ivory
 *  (`--color-accent-strong: #f7f3ea`), so white-on-ivory measured ~1.05:1 and
 *  every one of these labels was invisible while ENABLED — only the disabled
 *  state, which overrides the colour, could be read. The pairing is asserted
 *  in `src/__tests__/design-tokens.test.ts` rather than eyeballed.
 *
 *  The plate rests on `accent` and moves to `accent-strong` on hover, the
 *  same two-token step `.btn-tone-primary` makes (`src/index.css`): the two
 *  ivories ARE the rest/hover pair, so a plate that already rests on
 *  `accent-strong` has nowhere to go and hovers as a pure alpha nudge
 *  (issue #2900). */
export const V4_ZONE_CTA_PLATE =
    "bg-accent/90 text-xs font-bold text-surface-base shadow hover:bg-accent-strong";

/** The disabled half of a zone CTA: a CTA whose action is not legal right now
 *  stays visible and goes flat + muted rather than disappearing, so the tile
 *  does not reflow as legality changes. Split from the plate because
 *  `graveyard-activate-button` renders a menu row that is never disabled. */
export const V4_ZONE_CTA_DISABLED =
    "disabled:cursor-not-allowed disabled:bg-surface-elevated/80 disabled:text-text-muted disabled:shadow-none";

/** The full bottom-edge zone CTA: the plate + its disabled state, pinned to the
 *  bottom of the zone tile it belongs to. Six of the eight CTAs are exactly
 *  this; the two that differ (exile's inset pill, the graveyard activate menu
 *  row) compose the two halves above with their own box instead. */
export const V4_ZONE_CTA = `absolute inset-x-0 bottom-0 z-30 rounded-b px-1 py-1 ${V4_ZONE_CTA_PLATE} ${V4_ZONE_CTA_DISABLED}`;
/** {@link V4_ZONE_CTA} split for a CTA whose tooltip explains why it is
 *  disabled (`ControlTooltip.disabledHost`): the host takes the overlay box,
 *  the button fills it. */
export const V4_ZONE_CTA_HOST = "absolute inset-x-0 bottom-0 z-30 flex";
export const V4_ZONE_CTA_HOSTED = `w-full rounded-b px-1 py-1 ${V4_ZONE_CTA_PLATE} ${V4_ZONE_CTA_DISABLED}`;

/** Life at or below this reads as a LOW-LIFE plaque state (ADR 0103 §8 — the
 *  signal hues carry meaning, and "you are nearly dead" is the one life-total
 *  state worth a hue). Five is the conventional burn range; it is a display
 *  threshold only and the engine never reads it. */
export const V4_LOW_LIFE_THRESHOLD = 5;

/** The three plaque states of the issue's AC, in precedence order. `null` is
 *  the resting plaque. `attacked` beats `low` (being attacked at 3 life is
 *  still first and foremost being attacked); `active` is the quietest of the
 *  three and loses to both. */
export type PlaqueState = "attacked" | "low" | "active" | null;

/** Pick the plaque state from the three inputs the board already knows.
 *  Pure — the same arguments always give the same state, so the precedence is
 *  unit-testable away from React. */
export function plaqueState({
    hasPriority,
    underAttack,
    life,
}: {
    hasPriority: boolean;
    underAttack: boolean;
    life: number;
}): PlaqueState {
    if (underAttack) return "attacked";
    if (life <= V4_LOW_LIFE_THRESHOLD) return "low";
    if (hasPriority) return "active";
    return null;
}

/** CR 506.2 / 508.1a — in a two-player game the DEFENDING player is the one
 *  whose turn it is not, so a seat is "under attack" exactly while attackers
 *  have been declared and that seat is not the active player. Deliberately
 *  derived from `combat.attackerIds` rather than the phase: the state persists
 *  through the declare-blockers and combat-damage steps, which is when the
 *  plaque most needs to say it. */
export function isUnderAttack(
    combat: Combat | undefined,
    playerId: string,
    activePlayerId: string
): boolean {
    if (!combat || combat.attackerIds.length === 0) return false;
    return playerId !== activePlayerId;
}

/** Whether the mid-board line is WARM (`signal-opponent`) rather than the
 *  resting hairline. True while attackers are being declared (CR 508 — the
 *  step is open until the attack is confirmed) and for as long as attackers
 *  are on the board, so the line stays lit through blockers and damage rather
 *  than blinking off the instant the declaration is locked in. */
export function isCombatLineHot(combat: Combat | undefined): boolean {
    if (!combat) return false;
    return !combat.confirmed || combat.attackerIds.length > 0;
}

/** Which half of the table the turn light marks (PRD #11670, issue #11673):
 *  the seat of the player whose turn it is, relative to the viewer. Derived
 *  from the projected `activePlayerId` alone — never from priority, which
 *  moves within a turn. An empty id (no game yet) lights neither half. */
export function turnLightSide(
    activePlayerId: string,
    viewerId: string
): "viewer" | "opponent" | null {
    if (!activePlayerId) return null;
    return activePlayerId === viewerId ? "viewer" : "opponent";
}

/** Which hue the seat medallion's ring is lit in (PRD #11670, issue #11676):
 *  the seat whose turn it is lights its ring in its own seat hue — `self` for
 *  the viewer's seat, `opponent` for the other — and every other ring stays
 *  dark (`null`). Derived from the projected `activePlayerId` alone, like the
 *  turn light ({@link turnLightSide}): never from priority, which moves within
 *  a turn. An empty id (no game yet) lights no ring. */
export function seatMedallionRing(
    activePlayerId: string,
    viewerId: string,
    seatId: string
): "self" | "opponent" | null {
    if (!activePlayerId || activePlayerId !== seatId) return null;
    return seatId === viewerId ? "self" : "opponent";
}

/** The box-shadow a seat's plaque or phone ring wears, by interaction state,
 *  semantic tokens only (ADR 0103 §3). Precedence: an actionable targeting /
 *  damage-assignment state (accent-strong ivory, matching the target arrows)
 *  wins over every ambient plaque state, because it is the only one the player
 *  can act on; below it the three ambient states rank attacked → low life →
 *  active ({@link plaqueState}). */
export function plaqueShadow(
    state: PlaqueState,
    isTargetable: boolean,
    isDamagePickable: boolean,
    isPlayerPicked: boolean
): string | undefined {
    const STRONG = "var(--color-accent-strong)";
    if (isTargetable) {
        return `0 0 0 2px ${STRONG}, 0 0 16px 1px color-mix(in oklab, ${STRONG} 45%, transparent)`;
    }
    if (isDamagePickable) {
        return isPlayerPicked
            ? `0 0 0 3px ${STRONG}, 0 0 20px 2px color-mix(in oklab, ${STRONG} 55%, transparent)`
            : `0 0 0 2px ${STRONG}, 0 0 16px 1px color-mix(in oklab, ${STRONG} 45%, transparent)`;
    }
    if (state === "attacked") {
        // The same hue the incoming attack arrows and the warm mid-board line
        // use, so "an attack is aimed at this seat" reads as one signal.
        const ring = "var(--color-signal-opponent)";
        return `0 0 0 2px ${ring}, 0 0 18px 1px color-mix(in oklab, ${ring} 45%, transparent)`;
    }
    if (state === "low") {
        const ring = "var(--color-danger)";
        return `0 0 0 2px ${ring}, 0 0 18px 1px color-mix(in oklab, ${ring} 40%, transparent)`;
    }
    if (state === "active") {
        // Teal for both seats: v4's ivory accent would be indistinguishable
        // from the targeting ring above.
        const ring = "var(--color-secondary-accent)";
        return `0 0 0 2px ${ring}, 0 0 18px 1px color-mix(in oklab, ${ring} 40%, transparent)`;
    }
    return undefined;
}

/** The ring's lit hue, by seat — the seat-coloured signal tokens (ADR 0103
 *  §3: here, "it is this seat's turn"). */
export const SEAT_HUE = {
    self: "var(--color-signal-self)",
    opponent: "var(--color-signal-opponent)",
} as const;

/** The seat medallion ring's border + glow for one lit state
 *  ({@link seatMedallionRing}), for the phone ring and the opening roll; the
 *  desktop medallion has its own ({@link medallionRingStyle}). Dark: the strong hairline and no glow. Lit: the seat's hue and a soft
 *  halo in it. The one top-lit bevel is spelled inline because an inline
 *  `box-shadow` replaces the `inset-shadow-bevel` class's whole value; an
 *  `outer` shadow (the phone ring's plaque state) is appended after it. Both
 *  move on `--motion-light`, which collapses to 1ms under reduced motion. */
export function seatRingStyle(
    ring: "self" | "opponent" | null,
    outer?: string
): { borderColor: string; boxShadow: string; transition: string } {
    const transition =
        "border-color var(--motion-light) var(--motion-ease-standard), box-shadow var(--motion-light) var(--motion-ease-standard)";
    const base = "var(--inset-shadow-bevel), var(--shadow-resting)";
    const glow = ring
        ? `, 0 0 14px 1px color-mix(in oklab, ${SEAT_HUE[ring]} 45%, transparent)`
        : "";
    return {
        borderColor: ring ? SEAT_HUE[ring] : "var(--hairline-strong)",
        boxShadow: `${base}${glow}${outer ? `, ${outer}` : ""}`,
        transition,
    };
}

/** The chip every seat counter wears — poison, speed, energy, experience, the
 *  two locks, the clocks — over `Badge`'s `count` variant, so a row of them
 *  reads as one set (owner's prototype, issue #13159). */
export const SEAT_COUNTER_CHIP =
    "bg-surface px-2 font-semibold text-text shadow-resting [&>svg]:size-3.5!";

/** The DESKTOP medallion's ring band (owner's prototype, variant A; issue
 *  #13159), fading out on one side. It is drawn in `currentColor`, because a
 *  gradient cannot transition and a `color` can: the light still comes up on
 *  `--motion-light`.
 *
 *  `state` is the seat's state shadow ({@link medallionStateShadow}), painted
 *  round the ring: never a box around the whole seat. It sits on the band, not
 *  with the turn's glow ({@link medallionGlowStyle}), so it paints over that
 *  glow and appears at once. */
export function medallionRingStyle(
    ring: "self" | "opponent" | null,
    state?: string
): {
    color: string;
    backgroundImage: string;
    boxShadow: string | undefined;
    transition: string;
} {
    return {
        color: ring ? SEAT_HUE[ring] : "var(--hairline-strong)",
        backgroundImage:
            "conic-gradient(from 210deg, currentColor, var(--hairline), currentColor)",
        boxShadow: state,
        transition:
            "color var(--motion-light) var(--motion-ease-standard), box-shadow 200ms var(--motion-ease-standard)",
    };
}

/** The relief under the desktop medallion's ring and, on the seat's turn, its
 *  wide soft glow in the seat's hue. */
export function medallionGlowStyle(ring: "self" | "opponent" | null): {
    boxShadow: string;
    transition: string;
} {
    const glow = ring
        ? `, 0 0 22px color-mix(in oklab, ${SEAT_HUE[ring]} 47%, transparent)`
        : "";
    return {
        boxShadow: `var(--shadow-raised)${glow}`,
        transition:
            "box-shadow var(--motion-light) var(--motion-ease-standard)",
    };
}

/** {@link plaqueShadow} for the desktop medallion. Holding priority is the one
 *  state that gets no line of its own: it is true for most of a player's own
 *  turn, so a line would sit round the lit ring nearly always. It is a halo
 *  only; the controller pod says whose priority it is in words. */
export function medallionStateShadow(
    ...args: Parameters<typeof plaqueShadow>
): string | undefined {
    const [state, isTargetable, isDamagePickable] = args;
    if (state === "active" && !isTargetable && !isDamagePickable)
        return "0 0 18px 1px color-mix(in oklab, var(--color-secondary-accent) 40%, transparent)";
    return plaqueShadow(...args);
}
