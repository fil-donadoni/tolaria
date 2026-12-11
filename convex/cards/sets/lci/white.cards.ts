// LCI — white cards, split by colour per ADR 0043. The registry's
// `import * as lci from "./sets/lci/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { BAT_TOKEN } from "../../sharedTokens";
import { createMapTokenOp } from "../../abilities/tokens/mapToken";

// Get Lost — {1}{W} Instant. "Destroy target creature, enchantment, or
// planeswalker. Its controller creates two Map tokens." (LCI, issue #7234,
// Modern Scryfall oracle text, ADR 0004.) Authored DSL-first (ADR 0045) out of
// shipped Ops: `destroy` (CR 701.8) then `createToken` of `MAP_TOKEN_SPEC`
// (`abilities/tokens/mapToken.ts`, issue #2376), two of them.
//
// "Its controller" is the destroyed permanent's controller (CR 110.2), read as
// LAST KNOWN INFORMATION (CR 608.2h): once `destroy` has moved it to the
// graveyard it has no controller, so `{ controllerOf: { target: 0 } }` would
// resolve to nothing. `destroy`'s `bind` snapshots it first and the token Op
// reads `{ ref: "$c.controller" }` (Crumble, `atq/green.cards.ts`, same idiom).
// hand-tail: Its controller creates two Map tokens (#7234)
export const getLost = defineCard(() => ({
    id: "522aa72b-2b8c-484c-872b-f082101cee35",
    name: "Get Lost",
    rarity: "rare",
    oracleText:
        'Destroy target creature, enchantment, or planeswalker. Its controller creates two Map tokens. (They\'re artifacts with "{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery.")',
    manaCost: { X: 1, W: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: ["Creature", "Enchantment", "Planeswalker"],
        count: 1,
    },
    effects: [
        { op: "destroy", target: { target: 0 }, bind: "$c" },
        createMapTokenOp({ ref: "$c.controller" }, 2),
    ],
}));

// Sanguine Evangelist — {2}{W} Creature — Vampire Cleric 2/1 (LCI, issue
// #3222, parent PRD #1525). "Battle cry. When this creature enters or dies,
// create a 1/1 black Bat creature token with flying."
//
// The card that earned Battle cry (CR 702.91) its implementation. Both lines
// are declarative:
//
// 1. `staticAbilities: ["battle cry"]` is the WHOLE keyword. The CR 702.91a
//    triggered ability is injected at the `getDefinition` seam by
//    `expandKeywordTriggers` (`abilities/keywordTriggers.ts`, the exalted /
//    prowess mechanism, ADR 0054), so the printed keyword and the enforcing
//    trigger can never come apart. The card names it once and says nothing
//    else about it.
// 2. ONE Oracle line spanning two engine events (CR 603.2) => ONE Trigger
//    Descriptor whose head is a union of the two heads the vocabulary already
//    names, its own entry and its own death; the expander builds ONE ability
//    listening to both, never two triggers off one printed line. The dies half
//    looks back in time (CR 603.10a) to the source in its graveyard.
//
// The Bat is the shared `BAT_TOKEN` spec (`sharedTokens.ts`), so every Bat in
// the game is one synthesized token definition with one art and one client
// rehydration path.
export const sanguineEvangelist = defineCard(() => ({
    id: "269ddd84-fdc4-4c94-b183-32ecec56967c",
    name: "Sanguine Evangelist",
    rarity: "uncommon",
    oracleText:
        "Battle cry (Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.)\nWhen this creature enters or dies, create a 1/1 black Bat creature token with flying.",
    manaCost: { X: 2, W: 1 },
    types: ["Creature"],
    subtypes: ["Vampire", "Cleric"],
    power: 2,
    toughness: 1,
    staticAbilities: ["battle cry"],
    triggerDescriptors: [
        {
            id: "sanguine-evangelist-bat",
            oracleText:
                "When this creature enters or dies, create a 1/1 black Bat creature token with flying.",
            head: {
                kind: "union",
                heads: [
                    { kind: "entered", scope: "self" },
                    { kind: "died", scope: "self" },
                ],
            },
            effects: [
                {
                    op: "createToken",
                    token: BAT_TOKEN,
                    controller: "controller",
                    count: 1,
                },
            ],
        },
    ],
}));
