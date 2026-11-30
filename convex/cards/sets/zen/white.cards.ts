// ZEN — white cards, split by colour per ADR 0043. The registry's
// `import * as zen from "./sets/zen/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { chosenColorOf, defineCard } from "../../types";
import { COLOR_OPTIONS } from "../../abilities/chooseColor";

// Day of Judgment — "Destroy all creatures." (CR 701.8 mass destroy.) The
// first DSL card using the forEach construct (ADR 0045, issue #807 — the
// construct that closes the frozen grammar): the set of creatures is selected
// ONCE at construct entry (CR 608.2i, every player's battlefield — no
// `controller` scope) and each member is destroyed via the `$each` object
// ref. Destroy routes through the replacement layer, so indestructible
// indestructible creatures survive (CR 702.12) and regeneration shields apply — modern
// oracle text carries no "can't be regenerated" rider. Engine simplification (tracked-by: #7633)
// (flagged): members are destroyed sequentially in APNAP controller order
// rather than simultaneously; a member that leaves the battlefield
// mid-iteration is skipped (CR 608.2b).
//
// Home set = earliest paper printing (ADR 0041) = Zendikar (ZEN 8); it was first
// implemented against the M11 reprint, which filed it under the wrong home
// set and rendered the wrong art. That printing now rides along as a
// `CardPrint` in `m11/white.cards.ts`.
export const dayOfJudgment = defineCard(() => ({
    id: "2aa98fca-972b-46c2-bdec-6ace35c988d5", // ZEN 8
    name: "Day of Judgment",
    rarity: "rare",
    oracleText: "Destroy all creatures.",
    manaCost: { X: 2, W: 2 },
    types: ["Sorcery"],
    effects: [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                filter: { type: "Creature" },
            },
            effects: [{ op: "destroy", target: { ref: "$each" } }],
        },
    ],
}));

// Iona, Shield of Emeria — {6}{W}{W}{W} Legendary Creature — Angel 7/7.
// "Flying" — CR 702.9a, an `implemented` keyword (Guard A).
// "As Iona enters, choose a color." — CR 614.12a: the choice belongs to a
// replacement effect that modifies how the permanent enters, so it is made
// before Iona enters. Declared on `entersWith.asEnters` (one chokepoint for
// every entry path, cast or put onto the battlefield); the answer lands on
// `chosenModeId`, one mode per colour (CR 105.1, the five colours).
// "Your opponents can't cast spells of the chosen color." — CR 601.3a, a
// battlefield-scanned `cast-restriction` read by the shared cast gate: it
// forbids a caster other than Iona's controller whose spell's colours (layer
// 5, `getColors`) include the stored colour. No stored colour forbids nothing.
// hand-tail: Your opponents can't cast spells of the chosen color. (#10574)
export const ionaShieldOfEmeria = defineCard(() => ({
    id: "62458cfe-7231-4e09-b398-9c4d9330d08e", // ZEN
    name: "Iona, Shield of Emeria",
    rarity: "mythic",
    oracleText:
        "Flying\nAs Iona enters, choose a color.\nYour opponents can't cast spells of the chosen color.",
    manaCost: { X: 6, W: 3 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Angel"],
    power: 7,
    toughness: 7,
    staticAbilities: ["flying"],
    entersWith: { asEnters: [{ kind: "mode" }] },
    modes: COLOR_OPTIONS.map(({ id, label, color }) => ({
        id,
        label,
        color,
        oracleText: `Your opponents can't cast ${label.toLowerCase()} spells.`,
    })),
    staticEffects: [
        {
            kind: "cast-restriction",
            id: "iona-opponents-no-chosen-color-spells",
            forbids: (caster, spell, source, _state, ctx) => {
                if (caster === source.controllerId) return false;
                const chosen = chosenColorOf(
                    source as { chosenModeId?: string }
                );
                if (chosen.length === 0) return false;
                return ctx.getColors(spell).includes(chosen[0]);
            },
            oracleText: "Your opponents can't cast spells of the chosen color.",
        },
    ],
}));
