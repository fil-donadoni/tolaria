// OTJ — colorless cards, split by colour per ADR 0043. The registry's
// `import * as otj from "./sets/otj/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, AURA_AFFECTS_HOST } from "../../types";
import { wardTriggerDescriptor } from "../../abilities/ward";
import { equipAbility } from "../../abilities/equipment";
import { makeTapForMana } from "../../abilities";

// Lavaspur Boots — {1} Artifact — Equipment (Vintage Cube FREE wave 3, issue
// #1530, parent PRD #1525). "Equipped creature gets +1/+0 and has haste and
// ward {1}. Equip {1}."
//
// +1/+0 (`pt-buff`) and haste (`keyword-grant`) are the SAME
// `AURA_AFFECTS_HOST`-scoped continuous-static shape Cori-Steel Cutter
// (`tdm/red.cards.ts`, +1/+1/trample/haste) and Skullclamp (`dst/colorless.cards.ts`,
// +1/-1, the Equip {1} spine this card's own Equip ability reuses) already
// prove.
//
// Ward is the genuinely new composition: CR 702.21a Ward is a TRIGGERED
// ability (`wardAbility()`, `cards/abilities/ward.ts`, issue #1312 — fully
// unit-tested there as a PRINTED keyword, `abilities/__tests__/ward.test.ts`),
// not a plain keyword flag like haste, so a `keyword-grant` alone (which only
// pushes a reminder STRING into `staticAbilities`) cannot make it function —
// exactly the same reminder-vs-enforcement split shroud has (see Lightning
// Greaves, `mrd/colorless.cards.ts`). The enforcement half needs the granted
// permanent to gain the actual `TriggeredAbility` object, which is what
// `StaticTriggeredGrant` (`kind: "triggered-grant"`, `cards/types.ts`) is
// for — Energy Flux (`atq/blue.cards.ts`) and The Tabernacle at Pendrell Vale
// (`leg/colorless.cards.ts`) already prove the mechanism (a battlefield-wide grant
// via `triggeredGrantTemplates[]`, scanned as if printed on the recipient —
// `self` in the granted trigger IS the recipient, per `triggers.ts`'s
// `buildTriggerItem(state, permanent, ability.id, event)`, so `wardAbility`'s
// `self.id === event.target.id` match and its `spellTargetsSelfSource` pin
// (which resolves off `item.triggerSourceId`, set to the RECIPIENT's own id)
// both resolve correctly against the EQUIPPED CREATURE, not the Equipment).
// This card is simply the first to scope that same `applies` predicate to
// `AURA_AFFECTS_HOST` (an attach relationship) instead of a group filter —
// no new engine primitive, a new combination of two already-proven ones.
//
// The reminder string "ward {1}" is ALSO pushed via a `keyword-grant` (paired
// with the `triggered-grant`, mirroring Sterling Grove's shroud pattern) so
// the equipped creature's effective `staticAbilities` carries the
// board-visible keyword the Mechanics Registry's `ward` row documents,
// exactly as a printed ward creature would.
export const lavaspurBoots = defineCard(() => ({
    id: "e50709de-e6ef-4dbc-af1e-290fed279f34",
    name: "Lavaspur Boots",
    rarity: "uncommon",
    oracleText:
        "Equipped creature gets +1/+0 and has haste and ward {1}. (Whenever it becomes the target of a spell or ability an opponent controls, counter it unless that player pays {1}.)\nEquip {1}",
    manaCost: { generic: 1 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    staticEffects: [
        {
            kind: "pt-buff",
            applies: AURA_AFFECTS_HOST,
            power: 1,
            toughness: 0,
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "haste",
        },
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "ward {1}",
        },
        {
            kind: "triggered-grant",
            applies: AURA_AFFECTS_HOST,
            abilityId: "lavaspur-boots-ward",
        },
    ],
    // Kept off `triggerDescriptors` so Lavaspur Boots itself (never a
    // creature, never targetable the way its host is) doesn't fire its own
    // copy of the granted trigger — same convention as Energy Flux.
    triggerGrantDescriptors: [
        wardTriggerDescriptor({
            id: "lavaspur-boots-ward",
            cost: { generic: 1 },
            costLabel: "{1}",
        }),
    ],
    activatedAbilities: [
        equipAbility({
            id: "lavaspur-boots-equip",
            cost: { generic: 1 },
            oracleText: "Equip {1}",
        }),
    ],
}));

// Arid Archway — Land — Desert (hand tail, issue #11574, parent PRD #11554).
// "This land enters tapped.\nWhen this land enters, return a land you control
// to its owner's hand. If another Desert was returned this way, surveil 1.\n
// {T}: Add {C}{C}."
//
// The return is a mandatory `choose-permanents` pick over the controller's own
// lands (the source itself is a legal pick — Oracle says "a land", not
// "another") then a `moveZone` to hand, the Sunken Hope template
// (`pls/blue.cards.ts`). "If another Desert was returned this way" is a CR
// 608.2h last-known question asked of the picked snapshot (`boundMatchesFilter`,
// Minsc & Boo), with `excludeSource` for "another": returning the
// Archway itself never surveils. Surveil is `scryReorder` to the graveyard
// (CR 701.25, the surveil-land cycle's shape).
// hand-tail: When this land enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1. (#11574)
export const aridArchway = defineCard(() => ({
    id: "3f8c8fa2-12ab-4f6a-9f7a-2bc69e9ba024",
    name: "Arid Archway",
    rarity: "uncommon",
    oracleText:
        "This land enters tapped.\nWhen this land enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1. (Look at the top card of your library. You may put it into your graveyard.)\n{T}: Add {C}{C}.",
    types: ["Land"],
    subtypes: ["Desert"],
    entersTapped: true,
    // ADR 0182 §1 — the ETB is a Trigger Descriptor; the expander derives `matches`.
    triggerDescriptors: [
        {
            id: "arid-archway-bounce",
            oracleText:
                "When this land enters, return a land you control to its owner's hand. If another Desert was returned this way, surveil 1.",
            head: { kind: "entered", scope: "self" },
            effects: [
                {
                    op: "choice",
                    kind: "choose-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: { type: "Land" },
                    count: 1,
                    prompt: "Arid Archway: return a land you control to its owner's hand.",
                    bind: "$land",
                },
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$land" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "hand",
                            bind: "$returned",
                        },
                        {
                            op: "if",
                            predicate: {
                                boundMatchesFilter: { ref: "$returned" },
                                filter: {
                                    subtype: "Desert",
                                    excludeSource: true,
                                },
                            },
                            then: [
                                {
                                    op: "scryReorder",
                                    player: "controller",
                                    count: 1,
                                    destination: "graveyard",
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ],
    activatedAbilities: [
        makeTapForMana({
            id: "arid-archway-mana",
            oracleText: "{T}: Add {C}{C}.",
            produces: { C: 2 },
        }),
    ],
}));
