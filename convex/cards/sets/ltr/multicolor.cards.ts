// LTR — multicolor cards, split by colour per ADR 0043. The registry's
// `import * as ltr from "./sets/ltr/index.cards"` re-exports this module.
// Cards are classified by the colour identity of their mana cost (CR 202.2):
// lands and colourless artifacts (no coloured cost) live in colorless.ts.

import { defineCard, HISTORIC_FILTER } from "../../types";
import { enteredTrigger } from "../../abilities/triggers/enteredTrigger";
import { FOOD_TOKEN } from "../../sharedTokens";

// Arwen, Mortal Queen — {1}{G}{W} Legendary Creature — Elf Noble, 2/2 (LTR,
// issue #1318, closing tolaria#917's Arwen stub). Real Scryfall oracle text:
// "Arwen enters with an indestructible counter on it. {1}, Remove an
// indestructible counter from Arwen: Another target creature gains
// indestructible until end of turn. Put a +1/+1 counter and a lifelink
// counter on that creature and a +1/+1 counter and a lifelink counter on
// Arwen." Arwen carries no PRINTED keywords (Scryfall `keywords: []`) — her
// lifelink/indestructible are entirely a CR 122.1c consequence of the
// counters her own ability places, never a native `staticAbilities` entry.
//
// The original stub (ea8193fd, #921) called this blocked on
// `StaticEffectContext`/`PermanentView` having no counter-count access for
// static-effect predicates. That gap was independently closed by #1194's
// generic engine-level rule (CR 122.1c / 613.4d, `mechanicsRegistry.
// getKeywordCounterGrant` + `SpellContext.addCounter`/`removeCounter`): ANY
// permanent whose counter TYPE case-insensitively names an implemented
// keyword (flying, lifelink, indestructible, …) has that keyword for as long
// as the counter remains — no per-card `staticEffects[]` declaration needed
// or wanted (a redundant one here would double-grant onto `staticAbilities`
// via two provenances for the exact same rule). This is also the ONLY correct
// modeling for Arwen: her ability places a lifelink counter on an ARBITRARY
// other creature too, and only the board-agnostic engine rule (not a grant
// scoped to Arwen's own predicate) can grant that OTHER creature lifelink.
//
// What #1194 left unfinished for Arwen specifically — closed by #1318 in
// `gre/state.ts`:
//   (1) `entersWith.counters` (ETB) bypassed `addCounter`, so Arwen's own
//       "enters with an indestructible counter" never granted indestructible
//       at ETB. Fixed: the ETB-counter block now calls
//       `applyKeywordCounterGrant` on each type's 0 → present transition,
//       same guard `addCounter` uses.
//   (2) `payRemoveCounterCost` (the `cost.removeCounter` activation-cost
//       payment path — Arwen's OWN "Remove an indestructible counter from
//       Arwen" cost) bypassed `removeCounter`, so spending her last
//       indestructible counter to pay the cost never spliced indestructible
//       back out. Fixed: it now calls `unapplyKeywordCounterGrant` when the
//       paid type's count reaches zero.
// Issue #1318's other deliverable — `StaticEffectContext.getCounterCount`
// (`gre/layers.ts`) — is additional read-access infrastructure for a FUTURE
// staticEffects[] predicate that needs to condition a layer-6 grant on a
// permanent's counters (a non-exact-name-match case #1194 doesn't cover);
// Arwen doesn't consume it directly, for the reason above.
export const arwenMortalQueen = defineCard(() => ({
    id: "547f92d4-cd1d-4ca7-a6e2-6473b4d3c832",
    name: "Arwen, Mortal Queen",
    rarity: "mythic",
    oracleText:
        "Arwen enters with an indestructible counter on it.\n{1}, Remove an indestructible counter from Arwen: Another target creature gains indestructible until end of turn. Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on Arwen.",
    manaCost: { generic: 1, G: 1, W: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elf", "Noble"],
    power: 2,
    toughness: 2,
    // CR 122.1, 614.1c — she enters with a single indestructible counter,
    // which (CR 122.1c, closed gap (1) above) grants indestructible from the
    // moment she enters, not just after a later ability resolves.
    entersWith: { counters: [{ type: "indestructible", count: 1 }] },
    activatedAbilities: [
        {
            id: "arwen-empower",
            oracleText:
                "{1}, Remove an indestructible counter from Arwen: Another target creature gains indestructible until end of turn. Put a +1/+1 counter and a lifelink counter on that creature and a +1/+1 counter and a lifelink counter on Arwen.",
            cost: {
                mana: { generic: 1 },
                // CR 122.6 — legal only while Arwen has at least one
                // indestructible counter; closed gap (2) above splices the
                // grant back out if this spends her last one.
                removeCounter: { type: "indestructible", count: 1 },
            },
            useStack: true,
            // Static fallback (no legal target without the source id); the
            // dynamic form excludes Arwen herself — the Sorceress Queen
            // `excludeInstanceIds` pattern (CR 603.3d "another target
            // creature").
            targetRequirement: { type: "Creature", count: 1 },
            getTargetRequirement: (source) => ({
                type: "Creature",
                count: 1,
                excludeInstanceIds: [source.id],
            }),
            effects: [
                // "Another target creature gains indestructible until end of
                // turn" (CR 611.2a / 613.1f layer 6, temporary — independent
                // of the counter-driven grant, purged at CLEANUP).
                {
                    op: "grantAbility",
                    target: { target: 0 },
                    duration: { phase: "end-of-turn" },
                    ability: "indestructible",
                },
                // "Put a +1/+1 counter and a lifelink counter on that
                // creature" (CR 122.1; the lifelink counter grants lifelink
                // via CR 122.1c the instant it lands, engine-wide).
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: 1,
                },
                {
                    op: "counters",
                    action: "add",
                    counter: "lifelink",
                    target: { target: 0 },
                    count: 1,
                },
                // "...and a +1/+1 counter and a lifelink counter on Arwen."
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$source" },
                    count: 1,
                },
                {
                    op: "counters",
                    action: "add",
                    counter: "lifelink",
                    target: { ref: "$source" },
                    count: 1,
                },
            ],
        },
    ],
}));

// Samwise Gamgee — {G}{W} Legendary Creature — Halfling Peasant, 2/2 (LTR,
// modern Samwise Combo, issue #10548).
//   - "Whenever another nontoken creature you control enters, create a Food
//     token." — CR 603.6a enters trigger, `another-yours` over a nontoken
//     creature (CR 111.1); the token is the shared CR 111.10b `FOOD_TOKEN`.
//   - "Sacrifice three Foods: Return target historic card from your
//     graveyard to your hand." — CR 701.21a sacrifice cost over three Foods
//     the activator picks (`sacrificeFilterCount`, the Magda shape); CR 700.6
//     "historic" is the shared `HISTORIC_FILTER` over a graveyard `card`
//     target, then `moveZone` to hand (the Abstergo Entertainment body).
// hand-tail: Sacrifice three Foods: Return target historic card from your graveyard to your hand. (#11110)
export const samwiseGamgee = defineCard(() => ({
    id: "a1b6f13e-63d0-46bf-aa57-23c2dbdf62dd", // LTR 222
    name: "Samwise Gamgee",
    rarity: "rare",
    oracleText:
        'Whenever another nontoken creature you control enters, create a Food token. (It\'s an artifact with "{2}, {T}, Sacrifice this token: You gain 3 life.")\nSacrifice three Foods: Return target historic card from your graveyard to your hand. (Artifacts, legendaries, and Sagas are historic.)',
    manaCost: { G: 1, W: 1 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Halfling", "Peasant"],
    power: 2,
    toughness: 2,
    triggeredAbilities: [
        enteredTrigger({
            id: "samwise-gamgee-food",
            oracleText:
                "Whenever another nontoken creature you control enters, create a Food token.",
            scope: "another-yours",
            filter: { types: ["Creature"], isToken: false },
            effects: [
                {
                    op: "createToken",
                    token: FOOD_TOKEN,
                    controller: "controller",
                },
            ],
        }),
    ],
    activatedAbilities: [
        {
            id: "samwise-gamgee-recover",
            oracleText:
                "Sacrifice three Foods: Return target historic card from your graveyard to your hand.",
            cost: {
                sacrificeFilter: { subtypes: "Food" },
                sacrificeFilterCount: 3,
            },
            useStack: true,
            targetRequirement: {
                type: "card",
                count: 1,
                zone: "graveyard",
                controller: "you",
                typeOrSubtypeFilter: HISTORIC_FILTER,
            },
            effects: [{ op: "moveZone", target: { target: 0 }, to: "hand" }],
        },
    ],
}));
