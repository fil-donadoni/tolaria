// SOI (Shadows over Innistrad) — green cards, split by colour per ADR 0043.
// The registry's `import * as soi from "./sets/soi/index.cards"` resolves through
// soi/index.cards.ts. Cards are classified by the colour identity of their mana cost
// (CR 202.2).

import { defineCard } from "../../types";
import { investigateOp } from "../../abilities/tokens/clueToken";

// Tireless Tracker — "Landfall — Whenever a land you control enters,
// investigate. (Create a Clue token. It's an artifact with '{2}, Sacrifice
// this token: Draw a card.') Whenever you sacrifice a Clue, put a +1/+1
// counter on this creature." Unblocked by issue #1191 — a Clue is exactly a
// `createToken` Op (CR 111 / 701.7) with a token-scoped `activatedAbilities[]`
// (a new capability of `EffectTokenSpec`/`TokenSpec`, no new Op) plus a
// "whenever you sacrifice a <subtype>" `leftTrigger` (`cause: "sacrifice"` +
// a real `filter.subtypes` match, both newly threaded through
// `PermanentLeftEvent`). Both halves reuse shared factories: `landfallTrigger`
// (#694) for the ETB half, `leftTrigger` + `wasSacrificed` for the sac half.
export const tirelessTracker = defineCard(() => ({
    id: "ee8e9928-d9b2-4570-adb8-44b34115decd",
    name: "Tireless Tracker",
    oracleText:
        'Landfall — Whenever a land you control enters, investigate. (Create a Clue token. It\'s an artifact with "{2}, Sacrifice this token: Draw a card.")\nWhenever you sacrifice a Clue, put a +1/+1 counter on this creature.',
    rarity: "rare",
    manaCost: { X: 2, G: 1 },
    types: ["Creature"],
    subtypes: ["Human", "Scout"],
    power: 3,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "landfall-investigate",
            oracleText:
                "Landfall — Whenever a land you control enters, investigate.",
            // CR 603.6a / 109.2 — "a land you control enters".
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: ["Land"] },
            },
            effects: [investigateOp()],
        },
        // CR 701.21a / 205.3 — "whenever you sacrifice a Clue": a Clue YOU
        // control put into a graveyard as a sacrifice, never a destroy,
        // bounce or mill.
        {
            id: "sac-clue-counter",
            oracleText:
                "Whenever you sacrifice a Clue, put a +1/+1 counter on this creature.",
            head: {
                kind: "sacrificed",
                scope: "yours",
                filter: { subtypes: ["Clue"] },
            },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
}));
