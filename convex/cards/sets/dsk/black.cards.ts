// dsk — black cards (ADR 0043 colour split).
//
// Modern Scryfall oracle text is authoritative (ADR 0004); canonical
// name/cost/types/P-T are from Scryfall (id = DSK paper printing).

import { defineCard } from "../../types";

// Enduring Tenacity — {2}{B}{B} Enchantment Creature — Snake Glimmer, 4/3
// (issue #2085, the DSK "Enduring" cycle; the shared dies-trigger and its
// CR 205.1a / 613.1d derivation live in `abilities/enduringReturn.ts`).
//
// "Whenever you gain life, target opponent loses that much life." — a
// `life-gained` head scoped to the ability's controller (CR 109.5): an
// opponent's lifegain is not "you gain life". The event carries the
// POST-replacement amount actually gained, so a doubled or prevented gain
// drains for what really happened (CR 119.3); "that much" is the censused
// `$event.amount` number field. "Target opponent" is announced as the trigger
// goes on the stack (CR 603.3d); with no legal opponent the ability is removed
// from the stack and does nothing (CR 608.2b).
//
// "When Enduring Tenacity dies, if it was a creature, …" — the cycle's
// dies-trigger as a descriptor: a `died` self head with the CR 603.4
// intervening-if read off the death's last-known types (`departed-had-type`,
// CR 603.10a), and the `moveZone` body of `abilities/enduringReturn.ts`, which
// carries the CR 205.1a / 613.1d derivation of the enchantment type line.
//
// Guard C (issue #2701) — the Oracle compiler reads the lifegain line; the
// shared dies-trigger is the half its grammar still refuses, named here for
// the corpus backlog PRD #2693 ranks the next grammar rule by, quoted as
// printed for THIS card. Enduring Innocence carries its own line in the
// one-time baseline instead, which only ever shrinks.
// compiler-gap: When Enduring Tenacity dies, if it was a creature, return it to the battlefield under its owner's control. (#2693)
export const enduringTenacity = defineCard(() => ({
    id: "d5756d4b-3068-412c-8643-880d3459151e",
    name: "Enduring Tenacity",
    rarity: "rare",
    manaCost: { X: 2, B: 2 },
    types: ["Enchantment", "Creature"],
    subtypes: ["Snake", "Glimmer"],
    power: 4,
    toughness: 3,
    oracleText:
        "Whenever you gain life, target opponent loses that much life.\nWhen Enduring Tenacity dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
    triggerDescriptors: [
        {
            id: "enduring-tenacity-drain",
            oracleText:
                "Whenever you gain life, target opponent loses that much life.",
            head: { kind: "life-gained", scope: "your" },
            targetRequirement: {
                type: "player",
                count: 1,
                controller: "opponent",
            },
            effects: [
                {
                    op: "loseLife",
                    player: { target: 0 },
                    amount: { ref: "$event.amount" },
                },
            ],
        },
        {
            id: "enduring-tenacity-return",
            oracleText:
                "When Enduring Tenacity dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
            head: { kind: "died", scope: "self" },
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

// Valgavoth, Terror Eater — {6}{B}{B}{B} Legendary Creature — Elder Demon, 9/9
// (issue #10576, PRD #10522 modern Indomitable Creativity).
//
// "Ward—Sacrifice three nonland permanents." — the dashed ward string
// `expandWard` reads (Ward, CR 702.21a): unless the targeting player
// sacrifices three nonland permanents, the spell or ability is countered.
//
// "If a card you didn't control would be put into an opponent's graveyard from
// anywhere, exile it instead." — a graveyard-bound replacement (CR 614.1a) on
// the same chokepoint Dauthi Voidwalker rides. "A card": a token is left alone
// (CR 111.1). "You didn't control": the event's controller is the permanent's
// or spell's own, and for a card in any other zone its owner (CR 108.4a) — so a
// stolen creature of the opponent's that dies under your control still goes to
// its owner's graveyard. The redirect links the card to Valgavoth
// (`exiledWithSourceId`, CR 607.2b).
//
// "During your turn, you may play cards exiled with Valgavoth. If you cast a
// spell this way, pay life equal to its mana value rather than pay its mana
// cost." — `playsCardsExiledWithThis`, the linked-exile permission read live
// off the battlefield (`gre/linkedExilePlay.ts`, CR 607.2b): a land is played
// under the usual drop and timing, a spell is cast for life rather than its
// mana cost (CR 118.9 / 119.4).
// hand-tail: If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead. (#10576)
export const valgavothTerrorEater = defineCard(() => ({
    id: "7740ff55-67bb-409e-90f7-2c2c8b8c770a", // DSK 120
    name: "Valgavoth, Terror Eater",
    rarity: "mythic",
    oracleText:
        "Flying, lifelink\nWard—Sacrifice three nonland permanents.\nIf a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead.\nDuring your turn, you may play cards exiled with Valgavoth. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.",
    manaCost: { X: 6, B: 3 },
    types: ["Creature"],
    supertypes: ["Legendary"],
    subtypes: ["Elder", "Demon"],
    power: 9,
    toughness: 9,
    staticAbilities: [
        "flying",
        "lifelink",
        "ward—sacrifice three nonland permanents",
    ],
    replacementEffects: [
        {
            id: "valgavoth-terror-eater-exile",
            oracleText:
                "If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead.",
            eventKind: "graveyard-bound",
            appliesTo: (event, self) =>
                event.kind === "graveyard-bound" &&
                // CR 616.1f — an event another replacement already sent
                // elsewhere is no longer one that "would be put into" a
                // graveyard.
                event.destination === "graveyard" &&
                // CR 111.1 — "a card": a token is not one.
                event.isToken !== true &&
                // "an opponent's graveyard" — a card goes to its OWNER's.
                event.ownerId !== self.controllerId &&
                // CR 108.4a — "you didn't control".
                event.controllerId !== self.controllerId,
            replace: (event, ctx) => {
                if (event.kind !== "graveyard-bound") {
                    throw new Error("unexpected event kind");
                }
                return {
                    kind: "modified",
                    event: {
                        ...event,
                        destination: "exile",
                        // CR 607.2b — the cards "exiled with Valgavoth".
                        exiledWithSourceId: ctx.self.id,
                    },
                };
            },
        },
    ],
    // CR 607.2b / 601.3 / 305.1 / 118.9 — see the header.
    playsCardsExiledWithThis: {
        duringYourTurnOnly: true,
        manaCostReplacement: "life-equal-to-mana-value",
    },
}));

// Doomsday Excruciator — {B}{B}{B}{B}{B}{B} Creature — Demon, 6/6.
//
// "If it was cast" names no caster (CR 400.7d): a spell an opponent took
// control of still fires it, a reanimated or copied one does not. The exile is
// the top of the library down to its bottom six, so a library of six or fewer
// loses nothing (the Op clamps a negative count, CR 107.1b). No player may look
// at the cards (CR 406.3): the text grants no look, their owner included.
// hand-tail: "When this creature enters, if it was cast, each player exiles all but the bottom six cards of their library face down." (#14327)
export const doomsdayExcruciator = defineCard(() => ({
    id: "542c89b6-48c6-4fcb-8a4c-b5ed2fa1d384", // DSK
    name: "Doomsday Excruciator",
    rarity: "rare",
    oracleText:
        "Flying\nWhen this creature enters, if it was cast, each player exiles all but the bottom six cards of their library face down.\nAt the beginning of your upkeep, draw a card.",
    manaCost: { B: 6 },
    types: ["Creature"],
    subtypes: ["Demon"],
    power: 6,
    toughness: 6,
    staticAbilities: ["flying"],
    triggerDescriptors: [
        {
            id: "doomsday-excruciator-etb",
            oracleText:
                "When this creature enters, if it was cast, each player exiles all but the bottom six cards of their library face down.",
            head: { kind: "entered", scope: "self" },
            condition: { kind: "was-cast" },
            effects: [
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [
                        {
                            op: "exileTopOfLibrary",
                            player: { ref: "$each" },
                            count: {
                                difference: {
                                    from: {
                                        count: {
                                            zone: "library",
                                            controller: { ref: "$each" },
                                        },
                                    },
                                    minus: 6,
                                },
                            },
                            faceDown: true,
                            knownTo: "nobody",
                        },
                    ],
                },
            ],
        },
        {
            id: "doomsday-excruciator-upkeep",
            oracleText: "At the beginning of your upkeep, draw a card.",
            head: { kind: "phase", phase: "UPKEEP", scope: "your" },
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
}));
