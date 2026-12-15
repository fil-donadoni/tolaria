// RTR — green cards, split by colour per ADR 0043. The registry's
// `import * as rtr from "./sets/rtr/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";

const WORLDSPINE_WURM_ID = "543d55cb-3a6b-4620-af25-10ae74ed32c4";

// Worldspine Wurm — {8}{G}{G}{G} Creature — Wurm, 15/15 (issue #1307 residue,
// Cube FREE big green). "Trample\nWhen this creature dies, create three 5/5
// green Wurm creature tokens with trample.\nWhen Worldspine Wurm is put into
// a graveyard from anywhere, shuffle it into its owner's library." (CR
// 702.19 trample, CR 603.2 dies-trigger, CR 111 tokens, CR 701.24 shuffle a
// card into a library.)
//
// Two independent triggers (both DSL-first, already interpreter-exercised
// Ops — per-Op regime, ADR 0046, no hand-written test required):
//
// 1. "Dies" (CR 603.2, battlefield → graveyard only) — a `died` head scoped
//    to the source itself, body = `createToken` ×3.
//
// 2. "Put into a graveyard from ANYWHERE" is broader than "dies": the self
//    form of the `graveyard-entry` head (`selfGraveyardEntryTrigger`), which
//    functions from the graveyard the card reached by any route.
//
// The shuffle-into-library body composes two already-shipped Ops instead of
// the scoped-to-spell-resolution `shuffleSelfIntoLibrary` Op (which is
// explicitly documented as a no-op "for an ability" — mechanicsRegistry.ts —
// so it CANNOT be used from a triggered ability's effects): `moveZone`
// (graveyard-card → library, `bind`-snapshotting the OWNER — issue #1106,
// the Recoil precedent, inv/multicolor.cards.ts, since the oracle text says
// "owner's" and NOT "your" library, and a creature that died under a
// non-owner's control per CR 400.7/108.4 still goes to its OWNER's pile) +
// `libraryLook`(shuffle) on that snapshotted owner — moving a card to a
// library then shuffling the whole library IS the CR-701.24 "shuffle a card
// into a library" idiom (no separate primitive needed).
export const worldspineWurm = defineCard(() => ({
    id: WORLDSPINE_WURM_ID,
    rarity: "mythic",
    name: "Worldspine Wurm",
    oracleText:
        "Trample\nWhen this creature dies, create three 5/5 green Wurm creature tokens with trample.\nWhen Worldspine Wurm is put into a graveyard from anywhere, shuffle it into its owner's library.",
    manaCost: { X: 8, G: 3 },
    types: ["Creature"],
    subtypes: ["Wurm"],
    power: 15,
    toughness: 15,
    staticAbilities: ["trample"],
    triggerDescriptors: [
        {
            id: "worldspine-wurm-dies-tokens",
            oracleText:
                "When this creature dies, create three 5/5 green Wurm creature tokens with trample.",
            head: { kind: "died", scope: "self" },
            effects: [
                {
                    op: "createToken",
                    token: {
                        name: "Wurm",
                        types: ["Creature"],
                        subtypes: ["Wurm"],
                        power: 5,
                        toughness: 5,
                        colors: ["G"],
                        staticAbilities: ["trample"],
                        // Token print associated with Worldspine Wurm's own
                        // printing (Scryfall all_parts reverse-link, tdsc — the
                        // Duskmourn Commander deck Worldspine Wurm ships in),
                        // per the token-art matching convention (prefer the
                        // card's own printing where present).
                        imagePrintId: "54d5e60d-559d-49e0-a65e-80db721b142a",
                    },
                    controller: "controller",
                    count: 3,
                },
            ],
        },
        {
            id: "worldspine-wurm-shuffle",
            oracleText:
                "When Worldspine Wurm is put into a graveyard from anywhere, shuffle it into its owner's library.",
            head: { kind: "graveyard-entry", scope: "self" },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    to: "library",
                    bind: "$wurm",
                },
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { ref: "$wurm.owner" },
                },
            ],
        },
    ],
}));
