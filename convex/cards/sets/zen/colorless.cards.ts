// ZEN — colorless cards, split by colour per ADR 0043. The registry's
// `import * as zen from "./sets/zen/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.
import { defineCard } from "../../../../convex/cards/types";
import type {
    PermanentView,
    TriggerStateView,
} from "../../../../convex/cards/types";
import { equipAbility } from "../../../../convex/cards/abilities/equipment";
import { diedTrigger } from "../../../../convex/cards/abilities/triggers/diedTrigger";
import { enteredTrigger } from "../../../../convex/cards/abilities/triggers/enteredTrigger";

// Fetchland family (issue #677) — "{T}, Pay 1 life, Sacrifice this land:
// Search your library for a [Subtype] or [Subtype] card, put it onto the
// battlefield, then shuffle." (CR 701.23 search / 400.7 zone change / 701.24
// shuffle). DSL: `choice(zone: "library", filter: { subtype: [A, B] })` — the
// subtype array is an OR (Forest OR Island), mirroring `PermanentFilter`'s
// own array-OR semantics (issue #677) — + `moveZone(cards, from: "library",
// to: "battlefield")` (routes through `putFromLibraryOntoBattlefield`) +
// `libraryLook`(shuffle).

export const mistyRainforest = defineCard(() => ({
    id: "24a5cc2c-0fbf-4a5f-b175-6e0ffd0d0787",
    name: "Misty Rainforest",
    rarity: "rare",
    oracleText:
        "{T}, Pay 1 life, Sacrifice this land: Search your library for a Forest or Island card, put it onto the battlefield, then shuffle.",
    types: ["Land"],
    activatedAbilities: [
        {
            id: "misty-rainforest-fetch",
            oracleText:
                "{T}, Pay 1 life, Sacrifice this land: Search your library for a Forest or Island card, put it onto the battlefield, then shuffle.",
            cost: { tap: true, life: 1, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { subtype: ["Forest", "Island"] },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a Forest or Island card.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

export const aridMesa = defineCard(() => ({
    id: "16c8d2fa-54a7-46e8-980c-905258497c90",
    name: "Arid Mesa",
    rarity: "rare",
    oracleText:
        "{T}, Pay 1 life, Sacrifice this land: Search your library for a Mountain or Plains card, put it onto the battlefield, then shuffle.",
    types: ["Land"],
    activatedAbilities: [
        {
            id: "arid-mesa-fetch",
            oracleText:
                "{T}, Pay 1 life, Sacrifice this land: Search your library for a Mountain or Plains card, put it onto the battlefield, then shuffle.",
            cost: { tap: true, life: 1, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { subtype: ["Mountain", "Plains"] },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a Mountain or Plains card.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

export const scaldingTarn = defineCard(() => ({
    id: "327cf118-cc92-4073-85d0-94d2a0a6989a",
    name: "Scalding Tarn",
    rarity: "rare",
    oracleText:
        "{T}, Pay 1 life, Sacrifice this land: Search your library for an Island or Mountain card, put it onto the battlefield, then shuffle.",
    types: ["Land"],
    activatedAbilities: [
        {
            id: "scalding-tarn-fetch",
            oracleText:
                "{T}, Pay 1 life, Sacrifice this land: Search your library for an Island or Mountain card, put it onto the battlefield, then shuffle.",
            cost: { tap: true, life: 1, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { subtype: ["Island", "Mountain"] },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for an Island or Mountain card.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

export const marshFlats = defineCard(() => ({
    id: "45026d57-0324-4312-8b86-2e7d4f581ee9",
    name: "Marsh Flats",
    rarity: "rare",
    oracleText:
        "{T}, Pay 1 life, Sacrifice this land: Search your library for a Plains or Swamp card, put it onto the battlefield, then shuffle.",
    types: ["Land"],
    activatedAbilities: [
        {
            id: "marsh-flats-fetch",
            oracleText:
                "{T}, Pay 1 life, Sacrifice this land: Search your library for a Plains or Swamp card, put it onto the battlefield, then shuffle.",
            cost: { tap: true, life: 1, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { subtype: ["Plains", "Swamp"] },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a Plains or Swamp card.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

export const verdantCatacombs = defineCard(() => ({
    id: "7abd2723-2851-4f1a-b2d0-dfcb526472c3",
    name: "Verdant Catacombs",
    rarity: "rare",
    oracleText:
        "{T}, Pay 1 life, Sacrifice this land: Search your library for a Swamp or Forest card, put it onto the battlefield, then shuffle.",
    types: ["Land"],
    activatedAbilities: [
        {
            id: "verdant-catacombs-fetch",
            oracleText:
                "{T}, Pay 1 life, Sacrifice this land: Search your library for a Swamp or Forest card, put it onto the battlefield, then shuffle.",
            cost: { tap: true, life: 1, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { subtype: ["Swamp", "Forest"] },
                    // CR 701.23b — a stated quality never compels the find.
                    count: { min: 0, max: 1 },
                    prompt: "Search your library for a Swamp or Forest card.",
                    bind: "$picked",
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "battlefield",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

// Expedition Map — {1} Artifact. "{2}, {T}, Sacrifice this artifact: Search
// your library for a land card, reveal it, put it into your hand, then
// shuffle." The "reveal it" clause is a `reveal` Op on the picked card (issue
// #945, CR 701.20): it makes the found land known to every player, placed
// BEFORE the moveZone/shuffle so the knowledge rides the card into hand.
export const expeditionMap = defineCard(() => ({
    id: "c55bee97-593f-441f-b96c-a998d5212a55",
    name: "Expedition Map",
    rarity: "common",
    manaCost: { X: 1 },
    types: ["Artifact"],
    oracleText:
        "{2}, {T}, Sacrifice this artifact: Search your library for a land card, reveal it, put it into your hand, then shuffle.",
    activatedAbilities: [
        {
            id: "expedition-map-fetch",
            oracleText:
                "{2}, {T}, Sacrifice this artifact: Search your library for a land card, reveal it, put it into your hand, then shuffle.",
            cost: { mana: { X: 2 }, tap: true, sacrifice: true },
            useStack: true,
            effects: [
                {
                    op: "choice",
                    kind: "search-library",
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land" },
                    count: { min: 0, max: 1 }, // CR 701.23b: the find is optional
                    prompt: "Search your library for a land card.",
                    bind: "$picked",
                },
                {
                    op: "reveal",
                    player: "controller",
                    cards: { ref: "$picked" },
                },
                {
                    op: "moveZone",
                    cards: { ref: "$picked" },
                    player: "controller",
                    from: "library",
                    to: "hand",
                },
                { op: "libraryLook", action: "shuffle", player: "controller" },
            ],
        },
    ],
}));

// Blade of the Bloodchief (issue #8883). Two Oracle lines: the death trigger
// and Equip {1} (CR 702.6a, via the shared `equipAbility`).
//
// CR 700.4 — "dies" is battlefield → graveyard, for ANY creature of either
// player, so the trigger is `scope: "any"` (the Equipment itself is not a
// creature, so there is no self-death case to exclude).
// CR 301.5 — "equipped creature" is named by the text, not targeted
// (CR 115.10), so the counters go on `{ ref: "$host" }`, the Equipment's
// `attachedTo`; the Op skips when it is unattached (CR 608.2b).
// CR 614.15 — "put two +1/+1 counters on it INSTEAD" is read as the ONE effect
// the trigger has, branched on the host's live subtype (CR 613 layer 4: a
// granted Vampire type counts): `if` Vampire → two counters, else → one. The
// check runs at resolution, so a host that stopped being a Vampire since the
// trigger went on the stack gets one counter.
// hand-tail: Whenever a creature dies, put a +1/+1 counter on equipped creature. If equipped creature is a Vampire, put two +1/+1 counters on it instead. (#8883)
export const bladeOfTheBloodchief = defineCard(() => ({
    id: "7e4b42e5-0e60-4148-907e-456d9f3043be",
    name: "Blade of the Bloodchief",
    rarity: "rare",
    oracleText:
        "Whenever a creature dies, put a +1/+1 counter on equipped creature. If equipped creature is a Vampire, put two +1/+1 counters on it instead.\nEquip {1}",
    manaCost: { generic: 1 },
    types: ["Artifact"],
    subtypes: ["Equipment"],
    triggeredAbilities: [
        diedTrigger({
            id: "blade-of-the-bloodchief-counter",
            oracleText:
                "Whenever a creature dies, put a +1/+1 counter on equipped creature. If equipped creature is a Vampire, put two +1/+1 counters on it instead.",
            scope: "any",
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { ref: "$host" },
                        filter: { subtype: "Vampire" },
                    },
                    then: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$host" },
                            count: 2,
                        },
                    ],
                    else: [
                        {
                            op: "counters",
                            action: "add",
                            counter: "+1/+1",
                            target: { ref: "$host" },
                            count: 1,
                        },
                    ],
                },
            ],
        }),
    ],
    activatedAbilities: [
        equipAbility({
            id: "blade-of-the-bloodchief-equip",
            cost: { generic: 1 },
            oracleText: "Equip {1}",
        }),
    ],
}));

/** Permanents of `subtype` that `controllerId` controls, other than
 *  `exceptInstanceId` (the permanent that just entered). Reads the trigger
 *  state view, which carries each permanent's subtypes (CR 205.3i). */
function otherSubtypeControlled(
    state: TriggerStateView | undefined,
    controllerId: string,
    subtype: string,
    exceptInstanceId: string
): number {
    if (!state) return 0;
    let count = 0;
    for (const player of state.players)
        for (const card of player.battlefield)
            if (
                card.controllerId === controllerId &&
                card.id !== exceptInstanceId &&
                card.subtypes.includes(subtype)
            )
                count++;
    return count;
}

/** Is the entering permanent a `subtype` controlled by the source's
 *  controller (CR 603.6a, 109.2)? The event payload carries no subtypes, so it
 *  is read off the battlefield view. */
function enteredSubtypeYouControl(
    state: TriggerStateView | undefined,
    self: PermanentView,
    subtype: string,
    instanceId: string
): boolean {
    if (!state) return false;
    for (const player of state.players)
        for (const card of player.battlefield)
            if (card.id === instanceId)
                return (
                    card.controllerId === self.controllerId &&
                    card.subtypes.includes(subtype)
                );
    return false;
}

// Valakut, the Molten Pinnacle — Land (ZEN, issue #10606, modern-titan-shift).
// "This land enters tapped. Whenever a Mountain you control enters, if you
// control at least five other Mountains, you may have this land deal 3 damage
// to any target. {T}: Add {R}."
// One Oracle line = one trigger (CR 603.2). The "if" is an intervening-if
// (CR 603.4): checked when the Mountain enters AND again on resolution,
// counting Mountains other than the one that entered. The target is chosen as
// the trigger goes on the stack (CR 603.3d); the "may" is a cost-free `mayPay`
// decided on resolution.
// hand-tail: Whenever a Mountain you control enters, if you control at least five other Mountains, you may have this land deal 3 damage to any target. (#10606)
export const valakutTheMoltenPinnacle = defineCard(() => ({
    id: "37bce60d-2cb0-4772-9f5c-122a7ed426a0",
    name: "Valakut, the Molten Pinnacle",
    rarity: "rare",
    oracleText:
        "This land enters tapped.\nWhenever a Mountain you control enters, if you control at least five other Mountains, you may have this land deal 3 damage to any target.\n{T}: Add {R}.",
    manaCost: { X: 0 },
    types: ["Land"],
    entersTapped: true,
    activatedAbilities: [
        {
            id: "valakut-the-molten-pinnacle-mana",
            oracleText: "{T}: Add {R}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { R: 1 },
        },
    ],
    triggeredAbilities: [
        enteredTrigger({
            id: "valakut-the-molten-pinnacle-mountain-damage",
            oracleText:
                "Whenever a Mountain you control enters, if you control at least five other Mountains, you may have this land deal 3 damage to any target.",
            scope: "yours",
            // CR 603.4: the trigger only goes on the stack if the "if" holds, so
            // the count gates `matches` too; `interveningIf` is the re-check on
            // resolution.
            condition: (event, self, state) =>
                enteredSubtypeYouControl(
                    state,
                    self,
                    "Mountain",
                    event.instanceId
                ) &&
                otherSubtypeControlled(
                    state,
                    self.controllerId,
                    "Mountain",
                    event.instanceId
                ) >= 5,
            interveningIf: (event, self, state) =>
                otherSubtypeControlled(
                    state,
                    self.controllerId,
                    "Mountain",
                    event.instanceId
                ) >= 5,
            targetRequirement: { type: "any", count: 1 },
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    prompt: "Have this land deal 3 damage to the target?",
                    bind: "$damage",
                },
                {
                    op: "if",
                    predicate: { binding: "$damage" },
                    then: [
                        {
                            op: "dealDamage",
                            amount: 3,
                            to: { target: 0 },
                        },
                    ],
                },
            ],
        }),
    ],
}));
