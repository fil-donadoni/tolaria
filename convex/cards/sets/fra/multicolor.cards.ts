// FRA — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as fra from "./sets/fra/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost:
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import type { PermanentView } from "../../types";
import { empowerJaceOps } from "../../abilities/empowerJace";

// Avatar of Burgeoning Echoes — {G}{U} Creature — Avatar 2/3 (FRA, issue #7225,
// Vintage Cube). "Landfall — Whenever a land you control enters, empower Jace
// 2. / Planeswalkers you control have '[−10]: Put a +1/+1 counter on target
// creature for each land you control.'"
//
// Authored DSL-first (ADR 0045) out of shipped pieces, no new Op:
//   - the landfall half is an `entered` head (`yours`, a Land filter) splicing
//     `empowerJaceOps(2)` (CR 701.71a, `abilities/empowerJace.ts`);
//   - the second line is an `activated-grant` static whose template carries
//     `cost.loyalty` (issue #7199): CR 613.1f layer 6 puts a loyalty ability on
//     each planeswalker its controller controls, and CR 606.4 pays the cost on
//     the RECIPIENT. "For each land you control" is a battlefield `count`
//     read at resolution, so "you" is the walker's controller (the granter's
//     controller, which the grant's `applies` pins to).
// compiler-gap: "Landfall — Whenever a land you control enters, empower Jace N" (#8495)
export const avatarOfBurgeoningEchoes = defineCard(() => ({
    id: "5905995b-7a20-4602-a7cc-90aa5089a082",
    name: "Avatar of Burgeoning Echoes",
    rarity: "mythic",
    oracleText:
        'Landfall — Whenever a land you control enters, empower Jace 2. (Put two loyalty counters on a Jace token you control. If you don\'t control one, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card.")\nPlaneswalkers you control have "[−10]: Put a +1/+1 counter on target creature for each land you control."',
    manaCost: { G: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Avatar"],
    power: 2,
    toughness: 3,
    triggerDescriptors: [
        {
            id: "avatar-of-burgeoning-echoes-landfall",
            oracleText:
                "Landfall — Whenever a land you control enters, empower Jace 2.",
            head: {
                kind: "entered",
                scope: "yours",
                filter: { types: "Land" },
            },
            effects: empowerJaceOps(2),
        },
    ],
    staticEffects: [
        {
            kind: "activated-grant",
            applies: (target: PermanentView, source: PermanentView) =>
                target.types.includes("Planeswalker") &&
                target.controllerId === source.controllerId,
            abilityId: "avatar-of-burgeoning-echoes-minus10",
        },
    ],
    grantTemplates: [
        {
            id: "avatar-of-burgeoning-echoes-minus10",
            oracleText:
                "[−10]: Put a +1/+1 counter on target creature for each land you control.",
            cost: { loyalty: -10 },
            useStack: true,
            targetRequirement: { type: "Creature", count: 1 },
            effects: [
                {
                    op: "counters",
                    action: "add",
                    target: { target: 0 },
                    counter: "+1/+1",
                    count: {
                        count: {
                            zone: "battlefield",
                            controller: "controller",
                            filter: { type: "Land" },
                        },
                    },
                },
            ],
        },
    ],
}));

// Twinned Vision — {1}{U/R} Instant (FRA, issue #8656, modern-metagame).
// "Draw a card. If this spell wasn't cast from your hand, draw two cards
// instead. / Flashback—{1}{U/R}{U/R}, Discard a card."
//
// CR 601.2a — the branch reads the ZONE the spell was cast from (the
// `castFromZone` predicate on `StackItem.castFromZone`): a flashback cast is
// from the graveyard, so it draws two; a copy was never cast (CR 707.10), so
// the predicate reads false and it draws two as well, which is what "wasn't
// cast from your hand" says. CR 702.34a flashback, CR 701.9a discard — the flashback cost's
// discard leg joins the cast's one hand-cost picker (`FlashbackCost.discard`).
// hand-tail: "Draw a card. If this spell wasn't cast from your hand, draw two cards instead." (#8656)
export const twinnedVision = defineCard(() => ({
    id: "55f85984-0137-4899-8993-bbc8c4794d33",
    name: "Twinned Vision",
    rarity: "common",
    oracleText:
        "Draw a card. If this spell wasn't cast from your hand, draw two cards instead.\nFlashback—{1}{U/R}{U/R}, Discard a card. (You may cast this card from your graveyard for its flashback cost. Then exile it.)",
    manaCost: { X: 1, hybrid: [["U", "R"]] },
    types: ["Instant"],
    flashback: {
        mana: {
            X: 1,
            hybrid: [
                ["U", "R"],
                ["U", "R"],
            ],
        },
        discard: { count: 1 },
    },
    effects: [
        {
            op: "if",
            predicate: { castFromZone: "hand" },
            then: [{ op: "draw", player: "controller", count: 1 }],
            else: [{ op: "draw", player: "controller", count: 2 }],
        },
    ],
}));
