import type { EffectOp } from "../../cards/types";

/** CR 121.3 — the draw a cost-free `mayPay` offers ("you may draw a card"), or
 *  undefined when it offers something else. `next` is the Op after the offer:
 *  the draw is the offered action when it is the FIRST thing a yes does
 *  ("you may discard your hand. If you do, draw three cards" offers the
 *  discard). An offer with a cost is a choice to pay, which a draw limit does
 *  not stop. */
export function offeredDraw(
    offer: Extract<EffectOp, { op: "mayPay" }>,
    next: EffectOp | undefined
): Extract<EffectOp, { op: "draw" }> | undefined {
    if (offer.cost !== undefined || next?.op !== "if") return undefined;
    const { predicate } = next;
    if (!("binding" in predicate) || predicate.binding !== offer.bind)
        return undefined;
    const first = next.then[0];
    return first?.op === "draw" ? first : undefined;
}
