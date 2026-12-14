// BLC — white cards, split by colour per ADR 0043. The registry's
// `import * as blc from "./sets/blc/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { RABBIT_TOKEN } from "../../sharedTokens";

// Jacked Rabbit — {X}{1}{W} Creature — Rabbit Warrior 1/2 (issue #674), the
// catalogue's first Ravenous card (CR 702.156).
//
// Ravenous is the bare `"ravenous"` keyword: `expandRavenous`
// (`abilities/ravenous.ts`) expands it at the definition seam into both of
// its abilities — the CR 614.1c "enters with X +1/+1 counters" replacement
// and the CR 603.4 "if X is 5 or more, draw a card" enter trigger, which
// reads the X snapshot `chosenXOnCast` rather than the counter count.
//
// The attack trigger's token count reads `$source.power` — the creature's
// EFFECTIVE power through the layer system, so the Ravenous counters (and any
// other pump) are included, which is what "equal to this creature's power"
// means (CR 613). Ouroboroid (`sets/eoe/green.ts`) is the reference shape.
// hand-tail: Whenever this creature attacks, create a number of 1/1 white Rabbit creature tokens equal to this creature's power. (#8505)
export const jackedRabbit = defineCard(() => ({
    id: "2c695df6-6bf2-4e6b-8500-e3116137ca27",
    name: "Jacked Rabbit",
    rarity: "rare",
    // Scryfall: {X}{1}{W}. The generic {1} is a real pip alongside the {X}
    // marker — `ManaCost.generic` coexists with `X` exactly for this shape
    // (precedents: `sets/ice/black.cards.ts` {X}{2}{B}, `sets/jud/blue.cards.ts` {X}{1}{U}).
    manaCost: { X: "X", generic: 1, W: 1 },
    types: ["Creature"],
    subtypes: ["Rabbit", "Warrior"],
    power: 1,
    toughness: 2,
    oracleText:
        "Ravenous (This creature enters with X +1/+1 counters on it. If X is 5 or more, draw a card when it enters.)\nWhenever this creature attacks, create a number of 1/1 white Rabbit creature tokens equal to this creature's power.",
    staticAbilities: ["ravenous"],
    triggerDescriptors: [
        {
            id: "jacked-rabbit-attack-tokens",
            oracleText:
                "Whenever this creature attacks, create a number of 1/1 white Rabbit creature tokens equal to this creature's power.",
            // CR 508.3a — "whenever this creature attacks" fires once, as
            // it is declared an attacker.
            head: { kind: "attacks" },
            effects: [
                {
                    op: "createToken",
                    token: RABBIT_TOKEN,
                    controller: "controller",
                    // CR 613 — effective power at resolution, counters included.
                    count: { ref: "$source.power" },
                },
            ],
        },
    ],
}));
