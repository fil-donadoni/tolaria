// FRA — black cards, split by colour per ADR 0043. The registry's
// `import * as fra from "./sets/fra/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost:
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import type { PermanentView } from "../../types";
import { empowerJaceOps } from "../../abilities/empowerJace";

const planeswalkerYouControl = (
    target: PermanentView,
    source: PermanentView
): boolean =>
    target.types.includes("Planeswalker") &&
    target.controllerId === source.controllerId;

// Sanctum Lurker — {2}{B} Creature — Horror 3/2 (FRA, issue #7247, Vintage
// Cube). "When this creature enters, empower Jace 1. / Planeswalkers you
// control aren't put into their owners' graveyards for having 0 loyalty. /
// Planeswalkers you control have '[+2]: This planeswalker deals 1 damage to
// each opponent and you gain 1 life.'"
//
// Authored DSL-first (ADR 0045) out of shipped pieces, no new Op:
//   - the ETB is `enteredTrigger` (CR 603.6a) splicing `empowerJaceOps(1)`
//     (CR 701.71a, `abilities/empowerJace.ts`);
//   - the zero-loyalty line is a `permanent-guard` with `survivesZeroLoyalty`
//     (CR 704.5i exemption, issue #7199, gated in `sba.ts`);
//   - the third line is an `activated-grant` whose template carries
//     `cost.loyalty` (CR 613.1f layer 6; CR 606.4 pays the cost on the
//     RECIPIENT). "Each opponent" is `{ player: "opponent" }`, "you" the
//     walker's controller.
// hand-tail: Planeswalkers you control aren't put into their owners' graveyards for having 0 loyalty (#7247)
export const sanctumLurker = defineCard(() => ({
    id: "2185c08f-bb4d-49d5-8b6c-c629a48bb61c",
    name: "Sanctum Lurker",
    rarity: "rare",
    oracleText:
        'When this creature enters, empower Jace 1. (If you don\'t control a Jace planeswalker token, first create a blue Jace planeswalker token with "[−1]: Surveil 1" and "[−3]: Draw a card." Then put a loyalty counter on it.)\nPlaneswalkers you control aren\'t put into their owners\' graveyards for having 0 loyalty.\nPlaneswalkers you control have "[+2]: This planeswalker deals 1 damage to each opponent and you gain 1 life."',
    manaCost: { X: 2, B: 1 },
    types: ["Creature"],
    subtypes: ["Horror"],
    power: 3,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "sanctum-lurker-etb-empower",
            oracleText: "When this creature enters, empower Jace 1.",
            head: { kind: "entered", scope: "self" },
            effects: empowerJaceOps(1),
        },
    ],
    staticEffects: [
        {
            kind: "permanent-guard",
            id: "sanctum-lurker-zero-loyalty",
            applies: planeswalkerYouControl,
            survivesZeroLoyalty: true,
        },
        {
            kind: "activated-grant",
            applies: planeswalkerYouControl,
            abilityId: "sanctum-lurker-plus2",
        },
    ],
    grantTemplates: [
        {
            id: "sanctum-lurker-plus2",
            oracleText:
                "[+2]: This planeswalker deals 1 damage to each opponent and you gain 1 life.",
            cost: { loyalty: 2 },
            useStack: true,
            effects: [
                { op: "dealDamage", amount: 1, to: { player: "opponent" } },
                { op: "gainLife", player: "controller", amount: 1 },
            ],
        },
    ],
}));

// Dark Matter Manipulator — {B} Creature — Human Warlock 1/2 (FRA, issue
// #8613, Modern metagame). "When this creature enters, mill three cards. /
// This creature gets +2/+0 for every seven cards in your graveyard."
//
// Authored DSL-first (ADR 0045), no new Op:
//   - the ETB is `enteredTrigger` (CR 603.6a) over the shipped `mill` Op
//     (CR 701.17a — the top three cards of your library into your graveyard);
//   - the second line is a layer-7c `pt-buff` on itself (CR 613.4c) whose
//     `count` (one per seven) re-reads the controller's graveyard at every stat read: one
//     step of +2/+0 per FULL seven cards ("for every seven" counts whole
//     groups, so the quotient rounds down).
// hand-tail: This creature gets +2/+0 for every seven cards in your graveyard. (#8613)
export const darkMatterManipulator = defineCard(() => ({
    id: "4ec912d5-cbe7-4d07-9ece-b03ac02d3055",
    name: "Dark Matter Manipulator",
    rarity: "rare",
    oracleText:
        "When this creature enters, mill three cards.\nThis creature gets +2/+0 for every seven cards in your graveyard.",
    manaCost: { B: 1 },
    types: ["Creature"],
    subtypes: ["Human", "Warlock"],
    power: 1,
    toughness: 2,
    triggerDescriptors: [
        {
            id: "dark-matter-manipulator-etb-mill",
            oracleText: "When this creature enters, mill three cards.",
            head: { kind: "entered", scope: "self" },
            effects: [{ op: "mill", player: "controller", count: 3 }],
        },
    ],
    compiledStaticEffects: [
        {
            kind: "pt-buff",
            appliesTo: "self",
            power: 2,
            toughness: 0,
            count: { kind: "controller-graveyard-cards", per: 7 },
        },
    ],
}));

// Terminal Criticism — {1}{B} Instant (FRA, issue #14337). "Destroy target
// creature or planeswalker that's blue or red. You gain 1 life."
//
// Authored DSL-first (ADR 0045), no new Op: the target is a multi-type
// `["Creature", "Planeswalker"]` requirement restricted at announcement to
// permanents that are blue OR red (CR 202.2 — a multicolored object with
// either colour qualifies; OR-semantics `colorFilterAny`); destroy is
// CR 701.8a, and the life gain is a plain `gainLife` for the controller
// (CR 119.3), in the same resolution after the destroy.
// hand-tail: Destroy target creature or planeswalker that's blue or red. You gain 1 life. (#14337)
export const terminalCriticism = defineCard(() => ({
    id: "7ebd7e38-b27c-4c6e-aaea-e8ee5ba5e5df",
    name: "Terminal Criticism",
    rarity: "uncommon",
    oracleText:
        "Destroy target creature or planeswalker that's blue or red. You gain 1 life.",
    manaCost: { X: 1, B: 1 },
    types: ["Instant"],
    targetRequirement: {
        type: ["Creature", "Planeswalker"],
        count: 1,
        colorFilterAny: ["U", "R"],
    },
    effects: [
        { op: "destroy", target: { target: 0 } },
        { op: "gainLife", player: "controller", amount: 1 },
    ],
}));
