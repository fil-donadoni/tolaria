/**
 * How many cards the Bot-play sweep puts in the HOLDER's hand beside the card,
 * for a card whose script offers a may-pay HAND leg — "you may discard two
 * cards. If you do, draw three cards" (CR 118.3: a cost is payable only with
 * the resources to pay it).
 *
 * The position's hand holds one card beside the card under test, and the card
 * itself has left the hand by the time its script asks: a leg that spends two
 * or more cards can never be paid, the spell is only its unconditional part,
 * and passing on it is right — the card read `never-chosen`, a limit of the
 * harness, not a fact about the Bot. The hand learns the leg's size instead.
 * The held cards are opaque placeholders with no characteristics: a leg that
 * names a filter ("discard an instant card") still cannot be paid from them.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import type { CardDefinition, CostLegs } from "../../cards/types";

/** The cards each may-pay hand leg in the card's scripts spends, at any
 *  depth. */
function handLegCounts(node: unknown, out: number[] = []): number[] {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) handLegCounts(node[i], out);
        return out;
    }
    if (node === null || typeof node !== "object") return out;
    const rec = node as Record<string, unknown>;
    // Only a leg the holder can pay: an opponent's payment spends its own
    // hand; "any player may" includes the holder.
    if (
        rec.op === "mayPay" &&
        (rec.player === undefined ||
            rec.player === "controller" ||
            rec.player === "any-player")
    ) {
        const hand = (rec.cost as CostLegs | undefined)?.hand;
        if (hand)
            out.push(hand.requirements.reduce((n, req) => n + req.count, 0));
    }
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++) handLegCounts(childList[i], out);
    return out;
}

/** The most cards any may-pay hand leg of the card spends, or 0. The whole
 *  definition is walked: a compiled card carries its triggers as
 *  `triggerDescriptors`, a hand-written one as `triggeredAbilities`. */
export function mayPayHandCount(def: CardDefinition): number {
    return handLegCounts(def).reduce((m, n) => Math.max(m, n), 0);
}
