// DMU — black cards, split by colour per ADR 0043. The registry's
// `import * as dmu from "./sets/dmu/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../types";

// Sheoldred, the Apocalypse — {2}{B}{B} Legendary Creature — Phyrexian
// Praetor 4/5. "Deathtouch. Whenever you draw a card, you gain 2 life.
// Whenever an opponent draws a card, they lose 2 life." (CR 702.2 deathtouch
// as a static keyword string; CR 121.1 draw-triggered life swing on two
// `card-drawn` heads. The `scope: "opponents"` half hits THE DRAWING player's
// life total, read off the firing event, not the source's controller.
// Part of the #674 card-draw/card-advantage FREE tranche.)
export const sheoldredTheApocalypse = defineCard(() => ({
    id: "d67be074-cdd4-41d9-ac89-0a0456c4e4b2",
    name: "Sheoldred, the Apocalypse",
    rarity: "mythic",
    oracleText:
        "Deathtouch\nWhenever you draw a card, you gain 2 life.\nWhenever an opponent draws a card, they lose 2 life.",
    manaCost: { X: 2, B: 2 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Phyrexian", "Praetor"],
    power: 4,
    toughness: 5,
    staticAbilities: ["deathtouch"],
    triggerDescriptors: [
        {
            id: "sheoldred-your-draw-gain-life",
            oracleText: "Whenever you draw a card, you gain 2 life.",
            head: { kind: "card-drawn", scope: "your" },
            effects: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
        {
            id: "sheoldred-opponent-draw-lose-life",
            oracleText: "Whenever an opponent draws a card, they lose 2 life.",
            head: { kind: "card-drawn", scope: "opponents" },
            // protocol card: CR 119.3 — "they" is the DRAWING player, read off
            // the firing event. The Effect Script form (`loseLife` on
            // `$event.playerId`) is one the catalogue smoke sweep cannot run
            // yet, so the body stays imperative.
            // What the body does, as the sketch the Bot and the Capability derivator
            // read; never executed.
            // The drawing player is an opponent, the only one in a game of
            // two: `loseLife` reads a bound player ref as its caster.
            aiEffects: [{ op: "loseLife", player: "opponent", amount: 2 }],
            resolve: (ctx, event) => {
                if (event.type !== "CARD_DRAWN") return;
                ctx.loseLife(event.playerId, 2);
            },
        },
    ],
}));

// Cut Down — {B} Instant. "Destroy target creature with total power and
// toughness 5 or less." (CR 701.8 destroy; the target bound is the SUM of
// effective power and toughness — `totalPowerToughnessFilter`, CR 208.1 /
// CR 613.4c, issue #1352.)
// hand-tail: "Destroy target creature with total power and toughness 5 or less." (#1352)
export const cutDown = defineCard(() => ({
    id: "753db072-5d6a-4f37-8f7d-255572ecd3bd",
    name: "Cut Down",
    rarity: "uncommon",
    oracleText:
        "Destroy target creature with total power and toughness 5 or less.",
    manaCost: { B: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: "Creature",
        count: 1,
        totalPowerToughnessFilter: { max: 5 },
    },
    effects: [{ op: "destroy", target: { target: 0 } }],
}));
