// ONS — white cards, split by colour per ADR 0043. The registry's
// `import * as ons from "./sets/ons/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Exalted Angel — {4}{W}{W} Creature — Angel, 4/5. "Flying / Whenever this
// creature deals damage, you gain that much life. / Morph {2}{W}{W}"
//
// The pool's first MORPH card (CR 702.37, issue #2705). Morph is declared as
// the `morph` sibling field — the printed TURN-UP cost — and nothing else:
// the face-down cast is always "{3} rather than paying its mana cost"
// (CR 702.37a), a constant of the rule synthesized by
// `morphCastAlternativeCost` (`convex/gre/morph.ts`), so this card cannot
// declare a cast cost that disagrees with it. `staticAbilities` carries only
// `flying`: morph is a static ability in the CR's sense (CR 702.37a) but not
// one this engine's keyword pipeline models, exactly as `flashback` /
// `evoke` / `dash` are sibling fields rather than keyword strings.
//
// The lifegain clause is a `damage-dealt` head with this creature as the
// source and any recipient (CR 120.3), and a `gainLife` script whose amount is
// the firing event's `$event.amount` — the body its compiled twin emits.
export const exaltedAngel = defineCard(() => ({
    id: "c2213eac-cea4-4dfd-90c4-c1f466967e2e",
    rarity: "rare",
    name: "Exalted Angel",
    oracleText:
        "Flying\nWhenever this creature deals damage, you gain that much life.\nMorph {2}{W}{W} (You may cast this card face down as a 2/2 creature for {3}. Turn it face up any time for its morph cost.)",
    manaCost: { X: 4, W: 2 },
    types: ["Creature"],
    subtypes: ["Angel"],
    power: 4,
    toughness: 5,
    staticAbilities: ["flying"],
    // CR 702.37e — the cost to turn the face-down permanent face up as a
    // special action. NOT the cost of the face-down cast (CR 702.37a's {3}).
    morph: { X: 2, W: 2 },
    triggerDescriptors: [
        {
            id: "exalted-angel-lifegain",
            oracleText:
                "Whenever this creature deals damage, you gain that much life.",
            head: { kind: "damage-dealt", source: "self", recipient: "any" },
            effects: [
                {
                    op: "gainLife",
                    player: "controller",
                    amount: { ref: "$event.amount" },
                },
            ],
        },
    ],
}));
