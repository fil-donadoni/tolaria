// HOB — white cards, split by colour per ADR 0043. The registry's
// `import * as hob from "./sets/hob/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";
import { defineCard } from "../../types";
import { equipActivatedThisTurn } from "../../../gre/equipActivation";
import { hasEnduringStory } from "../../../gre/enduringStory";

// Kíli the Resourceful — {1}{W} Legendary Creature — Dwarf Scout, 1/2.
//
// "Storied" (CR 702.195) is the `storied` static keyword.
//
// "As long as you have an enduring story, you may pay {0} rather than pay the
// equip cost of the first equip ability you activate each turn." — a layer-6
// `activated-grant` (CR 613.1f) of a second, {0} Equip ability (CR 702.6a) to
// each Equipment you control, the Puresteel Paladin shape: the controller
// picks which Equip cost to pay, so paying {0} in place of the printed cost is
// the same choice an alternative cost offers (CR 118.9). The grant's source
// `condition` (CR 611.3a) holds only while the controller has an enduring
// story (CR 702.195b) AND has activated no Equip ability yet this turn
// (`PlayerState.equipActivationsThisTurn`, bumped by `recordActivation`), so
// the {0} offer disappears the moment the first Equip of the turn — printed or
// granted — is activated (CR 602.2b: the cost is paid on activation).
//
// "Whenever another Dwarf or Equipment you control enters, draw a card. This
// ability triggers only once each turn." — one `PERMANENT_ENTERED` trigger
// (CR 603.6a); `subtypes` is an any-of match, so Dwarf OR Equipment; the
// once-per-turn cap is `maxTriggersPerTurn: 1` (CR 603.2).
// hand-tail: As long as you have an enduring story, you may pay {0} rather than pay the equip cost of the first equip ability you activate each turn. (#10596)
export const kiliTheResourceful = defineCard(() => ({
    id: "1805532f-6d99-47d0-9529-5f5831a7fdc8", // HOB 17
    rarity: "rare",
    name: "Kíli the Resourceful",
    oracleText:
        "Storied (If you control three or more artifacts, legendaries, and/or Sagas, you have an enduring story for the rest of the game.)\nAs long as you have an enduring story, you may pay {0} rather than pay the equip cost of the first equip ability you activate each turn.\nWhenever another Dwarf or Equipment you control enters, draw a card. This ability triggers only once each turn.",
    manaCost: { X: 1, W: 1 },
    supertypes: ["Legendary"],
    types: ["Creature"],
    subtypes: ["Dwarf", "Scout"],
    power: 1,
    toughness: 2,
    staticAbilities: ["storied"],
    triggeredAbilities: [
        enteredTrigger({
            id: "kili-the-resourceful-dwarf-or-equipment-draw",
            oracleText:
                "Whenever another Dwarf or Equipment you control enters, draw a card. This ability triggers only once each turn.",
            scope: "another-yours",
            filter: { subtypes: ["Dwarf", "Equipment"] },
            maxTriggersPerTurn: 1,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        }),
    ],
    staticEffects: [
        {
            kind: "activated-grant",
            applies: (target, source, ctx) =>
                target.controllerId === source.controllerId &&
                ctx.hasSubtype(target, "Equipment"),
            condition: (source, state) =>
                hasEnduringStory(state, source.controllerId) &&
                !equipActivatedThisTurn(state, source.controllerId),
            abilityId: "kili-the-resourceful-equip-0",
        },
    ],
    grantTemplates: [
        {
            id: "kili-the-resourceful-equip-0",
            oracleText: "Equip {0}",
            cost: { mana: {} },
            sorcerySpeedOnly: true,
            targetRequirement: {
                type: "Creature",
                count: 1,
                controller: "you",
            },
            useStack: true,
            effects: [{ op: "attach", target: { target: 0 } }],
        },
    ],
}));
