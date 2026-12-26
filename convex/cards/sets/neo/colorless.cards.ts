// NEO — colorless cards, split by colour per ADR 0043. The registry's
// `import * as neo from "./sets/neo/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard } from "../../types";
import { channelAbility } from "../../abilities/channel";
import { LAND_SUBTYPE_MANA } from "../../../gre/constants";
import { CREATURE_SUBTYPES } from "../../../oracle/grammar/shared/subtypes";

// CR 601.2f self-host reduction (ADR 0096) — "This ability costs {1} less to
// activate for each legendary creature you control." Shared by both channel
// lands below: the SAME `CostReductionAmount` the ADR 0096 test names as its
// own worked example (`abilitySelfCostReduction.test.ts`). Generic-only
// (CR 601.2f), floored at zero by the shared resolver — never touches either
// land's coloured pip.
const LEGENDARY_CREATURE_COUNT = {
    perCount: { X: 1 },
    countFilter: { types: "Creature", supertypes: "Legendary" },
} as const;

// Boseiju, Who Endures — Legendary Land. "{T}: Add {G}.\nChannel — {1}{G},
// Discard this card: Destroy target artifact, enchantment, or nonbasic land
// an opponent controls. That player may search their library for a land
// card with a basic land type, put it onto the battlefield, then shuffle.
// This ability costs {1} less to activate for each legendary creature you
// control." (Scryfall oracle, NEO.)
//
// Target (CR 601.2c/2b): "artifact, enchantment, or nonbasic land an
// opponent controls" is `type: ["Artifact", "Enchantment", "Land"]` +
// `excludeSupertypes: "Basic"` (Wasteland's "nonbasic land" shape — the
// exclusion is a no-op on the Artifact/Enchantment branches, since only a
// Land ever carries the Basic supertype, CR 205.4a) + `controller:
// "opponent"`.
//
// The destroy's snapshot idiom is what makes "that player"
// resolvable AFTER the permanent leaves: `bind: "$destroyed"` captures the
// object's controller/owner BEFORE `ctx.destroy` runs, so the trailing
// `{ ref: "$destroyed.controller" }` reads CR 608.2h last-known information
// regardless of whether the destroy actually removed the permanent
// (indestructible) — the bind happens unconditionally, pre-effect, exactly
// like Agonizing Demise's `$slain` (`inv/multicolor.cards.ts`).
//
// "That player MAY search" (not a compulsory search that may merely fail to
// find) is the cost-free `mayPay` yes/no gate (CR 117.3a, issue #680) wrapped
// around the WHOLE search-then-shuffle tail via `if($search)`: declining
// means CR 701.23's search never begins at all, matching Formidable
// Speaker's `mayPay` + `if($discarded)` shape (`ecl/green.cards.ts`) exactly. Once
// accepted, the search itself may still fail to find nothing
// (`count: { min: 0, max: 1 }`, CR 701.23b) — Nature's Lore's compulsory-
// search shape (`ice/green.cards.ts`) — before the mandatory post-search shuffle.
//
// "a land card with a basic land type" (NOT "a basic land card" — a Triome or
// a dual with a basic land type qualifies, CR 305.6/205.3i) is
// `subtype: Object.keys(LAND_SUBTYPE_MANA)` — the five basic land subtypes,
// OR-matched (`EffectCardFilter.subtype`'s array semantics, issue #677) —
// never `supertype: "Basic"`, which would wrongly exclude a dual.
//
// hand-tail: Channel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control. (#2290)
export const boseijuWhoEndures = defineCard(() => ({
    id: "2135ac5a-187b-4dc9-8f82-34e8d1603416",
    name: "Boseiju, Who Endures",
    rarity: "rare",
    types: ["Land"],
    supertypes: ["Legendary"],
    manaCost: {},
    oracleText:
        "{T}: Add {G}.\nChannel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control.",
    activatedAbilities: [
        {
            id: "boseiju-mana",
            oracleText: "{T}: Add {G}.",
            cost: { tap: true },
            useStack: false,
            effect: (ctx) => ctx.addMana({ G: 1 }),
            manaProduced: { G: 1 },
        },
        channelAbility({
            id: "boseiju-channel",
            cost: { X: 1, G: 1 },
            oracleText:
                "Channel — {1}{G}, Discard this card: Destroy target artifact, enchantment, or nonbasic land an opponent controls. That player may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle. This ability costs {1} less to activate for each legendary creature you control.",
            targetRequirement: {
                type: ["Artifact", "Enchantment", "Land"],
                excludeSupertypes: "Basic",
                controller: "opponent",
                count: 1,
            },
            selfReduction: LEGENDARY_CREATURE_COUNT,
            effects: [
                {
                    op: "destroy",
                    target: { target: 0 },
                    bind: "$destroyed",
                },
                {
                    op: "mayPay",
                    player: { ref: "$destroyed.controller" },
                    prompt: "Search your library for a land card with a basic land type?",
                    bind: "$search",
                },
                {
                    op: "if",
                    predicate: { binding: "$search" },
                    then: [
                        {
                            op: "choice",
                            kind: "search-library",
                            player: { ref: "$destroyed.controller" },
                            zone: "library",
                            filter: {
                                type: "Land",
                                subtype: Object.keys(LAND_SUBTYPE_MANA),
                            },
                            count: { min: 0, max: 1 },
                            prompt: "Search your library for a land card with a basic land type (or none).",
                            bind: "$found",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$found" },
                            player: { ref: "$destroyed.controller" },
                            from: "library",
                            to: "battlefield",
                        },
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: { ref: "$destroyed.controller" },
                        },
                    ],
                },
            ],
        }),
    ],
}));

// Otawara, Soaring City — Legendary Land. "{T}: Add {U}.\nChannel — {3}{U},
// Discard this card: Return target artifact, creature, enchantment or
// planeswalker to its owner's hand. This ability costs {1} less to activate
// for each legendary creature you control." (Scryfall oracle, NEO, issue
// #2290.)
//
// No `controller` restriction (unlike Boseiju) — the printed target includes
// the activating player's OWN permanents, so `targetRequirement` omits it
// (defaults to any controller). Bounce is the target-based `moveZone` shape
// (`{ op: "moveZone", target, to: "hand" }`) — the SAME Op Witch Hunter's
// "Return target creature an opponent controls to its owner's hand"
// (`drk/white.cards.ts`) uses; the destination always resolves to the target's
// OWNER's hand (CR 400.7), matching "to its owner's hand" verbatim.
//
// Reuses ONLY already-exercised Ops (`moveZone`) — no hand-written per-card
// test needed beyond the catalogue-wide static sweep + generated smoke test
// (per-Op regime, `.claude/rules/gre-development.md`); the novel
// controller-of-object-as-acting-player shape that earns Boseiju its
// hand-written test does not appear here.
//
// compiler-gap: Channel — {3}{U}, Discard this card: Return target artifact, creature, enchantment or planeswalker to its owner's hand. This ability costs {1} less to activate for each legendary creature you control. (#8499)
export const otawaraSoaringCity = defineCard(() => ({
    id: "486d7edc-d983-41f0-8b78-c99aecd72996",
    name: "Otawara, Soaring City",
    rarity: "rare",
    types: ["Land"],
    supertypes: ["Legendary"],
    manaCost: {},
    oracleText:
        "{T}: Add {U}.\nChannel — {3}{U}, Discard this card: Return target artifact, creature, enchantment or planeswalker to its owner's hand. This ability costs {1} less to activate for each legendary creature you control.",
    activatedAbilities: [
        {
            id: "otawara-mana",
            oracleText: "{T}: Add {U}.",
            cost: { tap: true },
            useStack: false,
            effect: (ctx) => ctx.addMana({ U: 1 }),
            manaProduced: { U: 1 },
        },
        channelAbility({
            id: "otawara-channel",
            cost: { X: 3, U: 1 },
            oracleText:
                "Channel — {3}{U}, Discard this card: Return target artifact, creature, enchantment or planeswalker to its owner's hand. This ability costs {1} less to activate for each legendary creature you control.",
            targetRequirement: {
                type: ["Artifact", "Creature", "Enchantment", "Planeswalker"],
                count: 1,
            },
            selfReduction: LEGENDARY_CREATURE_COUNT,
            effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
        }),
    ],
}));

// Secluded Courtyard — Land. Cavern of Souls' shape (`avr/colorless.cards.ts`):
// the CR 614.12a as-enters type choice, a {C} ability, and an any-color ability
// whose mana is keyed on that choice. The restriction is the wider sibling,
// `chosen-type-creature-spell-or-ability` (CR 106.6): the mana also pays for an
// ability whose source is a creature of the chosen type.
// hand-tail: {T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type. (#14789)
export const secludedCourtyard = defineCard(() => ({
    id: "0539b1a5-8704-476f-ba1f-2fe01190e157",
    name: "Secluded Courtyard",
    rarity: "uncommon",
    oracleText:
        "As this land enters, choose a creature type.\n{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type.",
    manaCost: {},
    types: ["Land"],
    subtypes: [],
    entersWith: {
        asEnters: [
            { kind: "subtypes", from: [...CREATURE_SUBTYPES], count: 1 },
        ],
    },
    activatedAbilities: [
        {
            id: "secluded-courtyard-colorless",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
            effect: (ctx) => ctx.addMana({ C: 1 }),
        },
        {
            id: "secluded-courtyard-chosen-type",
            oracleText:
                "{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type.",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
            manaRestriction: "chosen-type-creature-spell-or-ability",
            // Representative fallback — the real choice resolves through
            // `manaChoices` above.
            manaProduced: { G: 1 },
            effect: (ctx) => ctx.addMana({ G: 1 }),
        },
    ],
}));
