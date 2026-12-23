// dsk — green cards (ADR 0043 colour split).
//
// Modern Scryfall oracle text is authoritative (ADR 0004); canonical
// name/cost/types/P-T are from Scryfall (id = DSK paper printing).

import { defineSplitCard } from "../../splitCard";
import { defineCard } from "../../types";

// Enduring Vitality — {1}{G}{G} Enchantment Creature — Elk Glimmer, 3/3
// (the DSK "Enduring" cycle; the shared dies-trigger and its
// CR 205.1a / 613.1d derivation live in `abilities/enduringReturn.ts`).
//
// "Vigilance" — CR 702.20a, a `staticAbilities` keyword; the registry row is
// `implemented`, so no allowlist entry is owed (Guard A).
//
// "Creatures you control have '{T}: Add one mana of any color.'" — CR 611.2a /
// 613.1f layer 6 ability GRANT. The granted ability lives on
// `grantTemplates[]` and an `activated-grant` static effect pushes it onto
// every matching permanent, the exact Earthlore / Mystic Might shape
// (`sets/ice/green.cards.ts`, `sets/ice/blue.cards.ts`) — with one axis widened: those are
// auras and use `AURA_AFFECTS_HOST`, while this is the catalogue's first GROUP
// activated-grant, so `applies` is a board predicate over creatures the
// source's controller controls rather than a single `attachedTo` id. The layer
// walk is already generic over `applies` (`gre/layer6.ts`) — the grant is
// recomputed continuously, so a creature that enters later gets the ability
// and loses it the moment Enduring Vitality leaves (CR 611.3b).
//
// Enduring Vitality is itself a creature you control, so it grants the mana
// ability to ITSELF too (the Oracle says "creatures you control", not "other
// creatures"). Once it has returned as an enchantment it is no longer a
// creature and drops out of its own grant, keeping the ability only for the
// rest of the board — which is the printed behaviour, not a special case.
//
// CR 605.1a — the granted ability IS a mana ability: no target, it could add
// mana on resolution, not a loyalty ability, and it moves no card to or from a
// library. So `useStack: false` (CR 605.3a — it never uses the stack and no
// player may respond). `manaChoices` enumerates the five colours, the same
// "add one mana of any color" shape Birds of Paradise ships
// (`sets/lea/green.cards.ts`); the tap-mana path reads GRANTED abilities through
// `getEffectiveActivatedAbilities` (issue #1880, Urza's Saga), so the auto-tap
// solver, the castability probe and the client menu all see it.
//
// CR 302.6 — the {T} in the granted cost means a summoning-sick creature
// cannot use it the turn it arrives. That falls out of the shared tap gate
// (`isTapLockedBySummoningSickness`); nothing here opts out of it.
//
// Guard C (issue #2701) — the Oracle compiler's grammar has no slot for
// either half of this card yet, so the fragments are named here for the
// corpus backlog PRD #2693 ranks the next grammar rule by. The shared
// dies-trigger fragment is the cycle's, quoted as printed for THIS card;
// Enduring Innocence carries its own line in the
// one-time baseline instead, which only ever shrinks.
// compiler-gap: Creatures you control have "{T}: Add one mana of any color." (#2693)
export const enduringVitality = defineCard(() => ({
    id: "9d76a30c-0431-4334-892a-9822dda9671a",
    name: "Enduring Vitality",
    rarity: "rare",
    manaCost: { X: 1, G: 2 },
    types: ["Enchantment", "Creature"],
    subtypes: ["Elk", "Glimmer"],
    power: 3,
    toughness: 3,
    oracleText:
        "Vigilance\nCreatures you control have \"{T}: Add one mana of any color.\"\nWhen Enduring Vitality dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
    staticAbilities: ["vigilance"],
    staticEffects: [
        {
            kind: "activated-grant",
            applies: (target, source) =>
                target.types.includes("Creature") &&
                target.controllerId === source.controllerId,
            abilityId: "enduring-vitality-any-color",
        },
    ],
    grantTemplates: [
        {
            id: "enduring-vitality-any-color",
            oracleText: "{T}: Add one mana of any color.",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
        },
    ],
    triggerDescriptors: [
        {
            id: "enduring-vitality-return",
            oracleText:
                "When Enduring Vitality dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
            head: { kind: "died", scope: "self" },
            // CR 603.4 + CR 603.10a — "if it was a creature" reads the death's
            // last-known types; the body is the cycle's `moveZone` with its
            // enchantment type line (`abilities/enduringReturn.ts`).
            condition: { kind: "departed-had-type", type: "Creature" },
            effects: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    from: "graveyard",
                    to: "battlefield",
                    entersAs: { types: ["Enchantment"], subtypes: [] },
                },
            ],
        },
    ],
}));

// Walk-In Closet // Forgotten Cellar — {2}{G} // {3}{G}{G}, Enchantment — Room
// on both halves: a PERMANENT split card (CR 709.5), so each door's text
// functions only while that door is unlocked, and the name, cost and type
// line are `defineSplitCard`'s derivation (ADR 0123 §2).
//
// Walk-In Closet: "You may play lands from your graveyard." — the graveyard
// play permission record (ADR 0093), the half's own, lent to the permanent
// while the door is unlocked.
//
// Forgotten Cellar: CR 709.5h — "When you unlock this door" triggers when the
// Room is given this door's unlocked designation, on entry with the door cast
// or by the unlock special action or an unlock effect. The body is Yawgmoth's
// Will's pair with the cast action alone: a turn-scoped grant to cast spells
// from your graveyard (`grantGraveyardPlay`, `actions: ["cast"]`) and the
// CR 614.1a "exile it instead" redirect for your graveyard this turn
// (`armGraveyardRedirect`).
// hand-tail: When you unlock this door, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead. (#14181)
export const walkInClosetForgottenCellar = defineCard(() =>
    defineSplitCard({
        id: "0adcd4e5-d542-4293-8774-ace2305ef820",
        rarity: "mythic",
        oracleText:
            "You may play lands from your graveyard.\nWhen you unlock this door, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead.",
        halves: [
            {
                name: "Walk-In Closet",
                manaCost: { X: 2, G: 1 },
                types: ["Enchantment"],
                subtypes: ["Room"],
                oracleText: "You may play lands from your graveyard.",
                graveyardPlayPermission: { actions: ["play-land"] },
            },
            {
                name: "Forgotten Cellar",
                manaCost: { X: 3, G: 2 },
                types: ["Enchantment"],
                subtypes: ["Room"],
                oracleText:
                    "When you unlock this door, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead.",
                triggerDescriptors: [
                    {
                        id: "forgotten-cellar-unlock",
                        oracleText:
                            "When you unlock this door, you may cast spells from your graveyard this turn, and if a card would be put into your graveyard from anywhere this turn, exile it instead.",
                        head: { kind: "door-unlocked" },
                        effects: [
                            {
                                op: "grantGraveyardPlay",
                                player: "controller",
                                actions: ["cast"],
                            },
                            {
                                op: "armGraveyardRedirect",
                                player: "controller",
                            },
                        ],
                    },
                ],
            },
        ],
    })
);
