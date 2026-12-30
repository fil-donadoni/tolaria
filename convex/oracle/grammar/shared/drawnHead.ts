/**
 * Trigger head: "whenever [you / an opponent / a player] draw(s) a card" and
 * "when[ever] [you / an opponent / a player] draw(s) [your / their] <Nth>
 * card (each turn | in a turn)".
 *
 * CR 121.1 — a player draws a card by putting the top card of their library
 * into their hand; CR 121.2 — cards are drawn one at a time, so the plain head
 * fires once per card drawn. The drawer reads as the card-drawn head's scope,
 * relative to the ability's controller (CR 109.5: "you" → `you`, CR 102.2:
 * "an opponent" → `opponents`, "a player" → `any`). The ordinal is the
 * drawing player's Nth draw this turn ("each turn" and "in a turn" are one
 * count), part of the trigger event (CR 603.2).
 *
 * Fail-closed: the possessive must agree with the drawer ("you … your",
 * "an opponent / a player … their"); the noun is exactly "a card" or "<Nth>
 * card"; a narrowing the engine's `CARD_DRAWN` event does not carry ("a
 * Dragon card", "during your turn", "first or second") is no row here.
 */

import type { TriggerHeadIR } from "./triggerHead";

type CardDrawnHeadIR = Extract<TriggerHeadIR, { readonly kind: "card-drawn" }>;

/** CR 109.5 + CR 102.2 — the drawer words, with the possessive each takes. */
const DRAWERS: ReadonlyMap<
    string,
    { readonly scope: CardDrawnHeadIR["scope"]; readonly possessive: string }
> = new Map([
    ["you draw", { scope: "you", possessive: "your" }],
    ["an opponent draws", { scope: "opponents", possessive: "their" }],
    ["a player draws", { scope: "any", possessive: "their" }],
]);

/** The ordinal words a printed Nth-draw head spells. */
const ORDINALS: ReadonlyMap<string, number> = new Map([
    ["first", 1],
    ["second", 2],
    ["third", 3],
    ["fourth", 4],
    ["fifth", 5],
    ["sixth", 6],
    ["seventh", 7],
    ["eighth", 8],
    ["ninth", 9],
    ["tenth", 10],
]);

/** "whenever <drawer> a card". */
const PLAIN = /^whenever (you draw|an opponent draws|a player draws) a card$/;

/** "when[ever] <drawer> <possessive> <ordinal> card (each turn | in a turn)". */
const ORDINAL =
    /^(?:when|whenever) (you draw|an opponent draws|a player draws) (your|their) (\S+) card (?:each turn|in a turn)$/;

/** The card-drawn head the span spells, or `null`. */
export function matchCardDrawnHead(span: string): CardDrawnHeadIR | null {
    const lower = span.toLowerCase();
    const plain = PLAIN.exec(lower);
    if (plain !== null)
        return { kind: "card-drawn", scope: DRAWERS.get(plain[1]!)!.scope };
    const ordinal = ORDINAL.exec(lower);
    if (ordinal === null) return null;
    const drawer = DRAWERS.get(ordinal[1]!)!;
    if (ordinal[2] !== drawer.possessive) return null;
    const nth = ORDINALS.get(ordinal[3]!);
    if (nth === undefined) return null;
    return { kind: "card-drawn", scope: drawer.scope, nthDrawThisTurn: nth };
}
