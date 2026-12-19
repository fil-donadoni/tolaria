// `learnOps` — declarative template for Learn (CR 701.48), the keyword ACTION
// printed as a spell's last line ("Learn.") or as a triggered or activated
// ability's effect ("When this creature enters, learn.").
//
// CR 701.48a: "Learn" means "You may discard a card. If you do, draw a card.
//   If you didn't discard a card, you may reveal a Lesson card you own from
//   outside the game and put it into your hand."
//
// NO new Effect Op (primitive reuse, ADR 0045 § primitive reuse): the rule's
// three sentences are the ordered composition of already-exercised Ops, the
// same call the `adapt` (CR 701.46) and `amass` (CR 701.47) rows made:
//   1. "You may discard a card." — the `mayPay` Op with a one-card hand
//      discard cost (the Gigapede encoding of "you may discard a card. If you
//      do, …"). Its boolean binding is the "if you do" evidence; an empty hand
//      cannot pay, so the answer is "no" and the else arm runs.
//   2. "If you do, draw a card." — the `if` construct's binding predicate,
//      `then` the `draw` Op.
//   3. "If you didn't discard a card, you may reveal a Lesson card you own
//      from outside the game and put it into your hand." — the `else` arm,
//      the `bringFromOutsideGame` Op (CR 400.11b, the reveal of CR 701.20a
//      included, optional by construction) filtered to the Lesson subtype.
//      Its pool is the player's sideboard (CR 400.11a).
//
// Mechanics Registry (`convex/cards/mechanicsRegistry.ts`) row `id: "learn"`
// is the name authority; its `binding` field points back to this factory.

import type { EffectOp } from "../types";

/** The ops of one Learn (CR 701.48a) by the resolving ability's controller.
 *  `bind` names the discard answer's binding; it must be unique within the
 *  script the ops join (the compiler passes its own fresh name). */
export function learnOps(bind: string): EffectOp[] {
    return [
        {
            op: "mayPay",
            player: "controller",
            cost: {
                hand: {
                    action: "discard",
                    requirements: [{ filter: {}, count: 1 }],
                },
            },
            prompt: "Learn: discard a card to draw a card?",
            bind,
        },
        {
            op: "if",
            predicate: { binding: bind },
            then: [{ op: "draw", player: "controller", count: 1 }],
            else: [
                {
                    op: "bringFromOutsideGame",
                    player: "controller",
                    filter: { subtype: "Lesson" },
                    prompt: "Learn: you may reveal a Lesson card you own from outside the game.",
                },
            ],
        },
    ];
}
