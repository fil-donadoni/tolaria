// AKH — white cards, split by colour per ADR 0043. The registry's
// `import * as akh from "./sets/akh/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";

// Gideon's Intervention — {2}{W}{W} Enchantment. "As this enchantment enters,
// choose a card name. Your opponents can't cast spells with the chosen name.
// Prevent all damage that would be dealt to you and permanents you control by
// sources with the chosen name."
//
// CR 614.12a — the as-enters name choice lands on `chosenName` (Pithing
// Needle's `{ kind: "name" }` leg). CR 601.3 — the cast lock is a read-time
// `cast-restriction` scoped to the source controller's opponents (CR 109.5),
// keyed on the source's `chosenName` through `hasChosenName` so a split card's
// either half is named. CR 615.1 — the prevention is the
// `damage-prevention-named-sources` static, read live at the damage funnel.
// hand-tail: Prevent all damage that would be dealt to you and permanents you control by sources with the chosen name. (#15234)
export const gideonsIntervention = defineCard(() => ({
    id: "6e2524fb-ec90-4f8e-b851-f78034edef3f", // AKH printing (scryfallId)
    rarity: "rare",
    name: "Gideon's Intervention",
    oracleText:
        "As this enchantment enters, choose a card name.\nYour opponents can't cast spells with the chosen name.\nPrevent all damage that would be dealt to you and permanents you control by sources with the chosen name.",
    manaCost: { X: 2, W: 2 },
    types: ["Enchantment"],
    entersWith: { asEnters: [{ kind: "name" }] },
    staticEffects: [
        {
            kind: "cast-restriction",
            id: "gideons-intervention-name-lock",
            forbids: (caster, spell, source, _state, ctx) =>
                caster !== source.controllerId &&
                source.chosenName !== undefined &&
                ctx.hasChosenName(spell, source.chosenName),
            oracleText:
                "Your opponents can't cast spells with the chosen name.",
        },
        {
            kind: "damage-prevention-named-sources",
            id: "gideons-intervention-damage-prevention",
            sourcesNamed: "chosen-name",
            oracleText:
                "Prevent all damage that would be dealt to you and permanents you control by sources with the chosen name.",
        },
    ],
}));
