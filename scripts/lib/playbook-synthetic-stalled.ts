// `playbook:synthetic plan`'s stalled-seat filter (issue #13553, PRD issue
// #11330). A Bot-against-Bot game can hold a seat that is not playing Magic:
// it kept a hand that never found a second land, or it cast nothing. A fit
// that learns from such positions learns decisions real games do not ask
// (attacking an empty board), so `plan` leaves them out of the selection.
//
// A position is STALLED when, after both seats had three turns, a seat
//   - has at most one land on the battlefield (`one-land`), or
//   - has cast no spell this game and controls no nonland permanent
//     (`nothing-played`),
// unless the OTHER seat took a land this game: a card of the other seat that
// can destroy, exile or bounce a land (`removalOf` reaching a land: Stone
// Rain, Armageddon, Boomerang, Wasteland) lies in its graveyard or exile —
// it was cast or activated. Read from the position itself (the game's record
// up to that decision), never from a deck name: against land destruction one
// land is real play. A card of the other seat that took something else
// (Vindicate on a creature) keeps the position too — a keep never teaches a
// wrong decision, a drop only loses one.
//
// The filter does not touch the Bot: why a hand with no land is kept is the
// mulligan work of PRD issue #12020.

import { tryGetExpandedCardByName } from "../../convex/cards/catalogue";
import { isLandDefinition } from "../../convex/gre/constants";
import {
    reachesLand,
    removalOf,
} from "../../convex/gre/ai/capabilities/rules/removal";
import type { SyntheticPosition } from "../../convex/gre/ai/playbook/syntheticTypes";

/** Why a position was left out, in the order a position is read. */
export const STALLED_REASONS = ["one-land", "nothing-played"] as const;
export type StalledReason = (typeof STALLED_REASONS)[number];

/** Turns each seat has taken before a stalled seat counts: three. */
export const STALLED_AFTER_TURNS = 3;

/** What the filter reads of a card, by name. */
export type StalledCardFacts = {
    isLand(name: string): boolean;
    /** Whether the card can destroy, exile or bounce a land. */
    takesLand(name: string): boolean;
};

/** The facts read from the catalogue's definitions, memoised by name. An
 *  unknown name (a token) is a nonland card that takes no land. */
export function cardFactsByName(): StalledCardFacts {
    const memo = new Map<string, { land: boolean; takes: boolean }>();
    const read = (name: string) => {
        let facts = memo.get(name);
        if (facts === undefined) {
            const def = tryGetExpandedCardByName(name);
            facts = {
                land: def !== null && isLandDefinition(def),
                takes: def !== null && removalOf(def).reaches.some(reachesLand),
            };
            memo.set(name, facts);
        }
        return facts;
    };
    return {
        isLand: (name) => read(name).land,
        takesLand: (name) => read(name).takes,
    };
}

type Seat = "me" | "opp";
type SpecCard = SyntheticPosition["spec"]["cards"][number];

const otherSeat = (seat: Seat): Seat => (seat === "me" ? "opp" : "me");

/** The seat that controls this permanent, null off the battlefield. A card
 *  with no zone is on the battlefield, and a spec places a permanent under
 *  the seat controlling it now (`owner`; its `control` ledger keeps the
 *  printed owner). */
function controllerOf(card: SpecCard): Seat | null {
    return (card.zone ?? "battlefield") === "battlefield" ? card.owner : null;
}

/** Why `seat` is stalled in `position`, or null when it is playing. */
function seatStalled(
    position: SyntheticPosition,
    seat: Seat,
    facts: StalledCardFacts
): StalledReason | null {
    const cards = position.spec.cards;
    const other = otherSeat(seat);
    const tookLand = cards.some(
        (c) =>
            c.owner === other &&
            (c.zone === "graveyard" || c.zone === "exile") &&
            facts.takesLand(c.name)
    );
    if (tookLand) return null;
    const mine = cards.filter((c) => controllerOf(c) === seat);
    const lands = mine.filter((c) => facts.isLand(c.name)).length;
    if (lands <= 1) return "one-land";
    const cast = position.spec.spellsCastThisGame?.[seat] ?? 0;
    if (cast === 0 && mine.every((c) => facts.isLand(c.name))) {
        return "nothing-played";
    }
    return null;
}

/** Why `position` is left out, or null when it is kept: read only once both
 *  seats had three turns — before, one land is still an opening. */
export function stalledReasonOf(
    position: SyntheticPosition,
    facts: StalledCardFacts
): StalledReason | null {
    const turns = position.spec.turnsTaken;
    if (
        (turns?.me ?? 0) < STALLED_AFTER_TURNS ||
        (turns?.opp ?? 0) < STALLED_AFTER_TURNS
    ) {
        return null;
    }
    const reasons = (["me", "opp"] as const)
        .map((seat) => seatStalled(position, seat, facts))
        .filter((r): r is StalledReason => r !== null);
    return STALLED_REASONS.find((r) => reasons.includes(r)) ?? null;
}

/** The rows kept, and the count left out per reason. */
export function leaveOutStalled<R extends { position: SyntheticPosition }>(
    rows: readonly R[],
    facts: StalledCardFacts
): { kept: R[]; leftOut: Partial<Record<StalledReason, number>> } {
    const kept: R[] = [];
    const leftOut: Partial<Record<StalledReason, number>> = {};
    for (const row of rows) {
        const reason = stalledReasonOf(row.position, facts);
        if (reason === null) kept.push(row);
        else leftOut[reason] = (leftOut[reason] ?? 0) + 1;
    }
    return { kept, leftOut };
}

/** `plan`'s lines on the filter: the count left out per reason, of `of`. */
export function formatStalledCounts(
    leftOut: Partial<Record<StalledReason, number>>,
    of: number
): string {
    const total = STALLED_REASONS.reduce((s, r) => s + (leftOut[r] ?? 0), 0);
    const pct = (n: number) => (of === 0 ? "0.0" : ((100 * n) / of).toFixed(1));
    const lines = [
        `  stalled seats left out: ${total} of ${of} (${pct(total)}%) — --keep-stalled keeps them`,
    ];
    for (const reason of STALLED_REASONS) {
        const n = leftOut[reason] ?? 0;
        lines.push(
            `    ${reason.padEnd(16)} ${String(n).padStart(6)}  (${pct(n)}%)`
        );
    }
    return lines.join("\n");
}
