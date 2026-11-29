// KTK — multicolour cards, split by colour per ADR 0043. The registry's
// `import * as ktk from "./sets/ktk/index.cards"` re-exports this module.
// Modern Scryfall oracle text is authoritative (ADR 0004).

import { defineCard } from "../../types";

// Deflecting Palm — {R}{W} Instant. "The next time a source of your choice
// would deal damage to you this turn, prevent that damage. If damage is
// prevented this way, Deflecting Palm deals that much damage to that source's
// controller."
//
// CR 609.7a — the source is chosen as the effect is created (any permanent or
// spell on the stack, never targeted): a `pick-source` choice. CR 615.1a — the
// shield is a prevention effect on the next damage event from that source to
// the caster (`preventDamage` `"next-from-source"`). CR 615.5 — "If damage is
// prevented this way…" is the prevention effect's additional effect, taking
// place immediately afterward: the shield's `then` rider, not a trigger, so
// this spell (by its last known information) deals the prevented amount to the
// source's controller with no stack object in between.
// hand-tail: The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, {self} deals that much damage to that source's controller. (#10563)
export const deflectingPalm = defineCard(() => ({
    id: "32374918-1bcb-4516-96af-f27da752517e",
    rarity: "rare",
    name: "Deflecting Palm",
    oracleText:
        "The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, Deflecting Palm deals that much damage to that source's controller.",
    manaCost: { R: 1, W: 1 },
    types: ["Instant"],
    effects: [
        {
            op: "choice",
            kind: "pick-source",
            player: "controller",
            zone: "battlefield-or-stack",
            count: 1,
            prompt: "Choose the source whose next damage to you this turn is prevented.",
            bind: "$chosen",
        },
        {
            op: "preventDamage",
            mode: "next-from-source",
            source: { ref: "$chosen" },
            to: { player: "controller" },
            duration: { phase: "end-of-turn" },
            then: { dealPreventedAmountTo: "source-controller" },
        },
    ],
}));
