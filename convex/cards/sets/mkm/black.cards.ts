// MKM — black cards, split by colour per ADR 0043. The registry's
// `import * as mkm from "./sets/mkm/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Outrageous Robbery — {X}{B}{B} Instant.
//
// "Target opponent exiles the top X cards of their library face down. You may
// look at and play those cards for as long as they remain exiled. If you cast
// a spell this way, you may spend mana as though it were mana of any type to
// cast it."
//
// Two existing Ops, no new one (ADR 0045): `exileTopOfLibrary` on the target
// opponent's library, FACE DOWN (CR 406.3) with `knownTo: "controller"` — the
// caster is who may look, not the exiling opponent — linked to the source
// (CR 607), then `grantCastFromExile` over those linked cards, open while they
// stay exiled, "play" (CR 305.9) so lands count, with `manaSubstitution:
// "any-type"` (CR 609.4b) riding each card.
//
// hand-tail: Target opponent exiles the top X cards of their library face down. You may look at and play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any type to cast it. (#14368)
export const outrageousRobbery = defineCard(() => ({
    id: "b87813fa-ad12-4062-bb9e-436d8418fba5",
    name: "Outrageous Robbery",
    rarity: "rare",
    manaCost: { X: "X", B: 2 },
    types: ["Instant"],
    oracleText:
        "Target opponent exiles the top X cards of their library face down. You may look at and play those cards for as long as they remain exiled. If you cast a spell this way, you may spend mana as though it were mana of any type to cast it.",
    targetRequirement: { type: "player", count: 1, controller: "opponent" },
    effects: [
        {
            op: "exileTopOfLibrary",
            player: { target: 0 },
            count: { X: true },
            faceDown: true,
            knownTo: "controller",
            linkToSource: true,
        },
        {
            op: "grantCastFromExile",
            card: { exiledWithSource: true },
            player: "controller",
            window: "while-exiled",
            includesLand: true,
            manaSubstitution: "any-type",
        },
    ],
}));
