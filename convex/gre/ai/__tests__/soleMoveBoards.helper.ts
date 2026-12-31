// Positions in which the Bot has exactly ONE move at the root: what they assert
// is the ENUMERATION, never a preference, so no search runs over them. Each
// names the mechanism that leaves the one move (`soleMoveCandidates.bot.test.ts`
// checks them all); tests of a mechanism read its board from here by label.

import type { ScenarioSpec } from "../../../debugScenarioSpec";
import type { GameState } from "../../state";
import type { Move } from "../../moves";
import { isCategorizedPickLegal } from "../../categorizedPick";
import {
    MOUNTAINS_5,
    answersRaisedTargetLegally,
    namesOneOf,
} from "../blade/scenarioPredicates";
import type { BladeScenario, BladeSeat, MoveMatcher } from "../blade/types";

/** A position a test reads without a search. */
export type PositionBoard = {
    label: string;
    /** Why the candidate list is what the board claims, in one line. */
    reason: string;
    bot: BladeSeat;
    spec: ScenarioSpec;
    setup?: BladeScenario["setup"];
    deckKnowledge?: BladeScenario["deckKnowledge"];
};

/** What a matcher cannot say about a move. */
export type MoveClaim = {
    claim: string;
    holds: (move: Move, state: GameState) => boolean;
};

export type BoardGroup<B extends PositionBoard> = {
    mechanism: string;
    boards: B[];
};

export type SoleMoveBoard = PositionBoard & {
    /** The one root move. */
    sole: MoveMatcher;
    /** The useless move the unpruned enumeration offers and the root drops.
     *  Absent: the move is never enumerated at all. */
    dropped?: MoveMatcher;
    /** What `sole` cannot say about the one move. */
    also?: MoveClaim;
};

export const SOLE_MOVE_BOARDS: BoardGroup<SoleMoveBoard>[] = [
    {
        mechanism: "the resolution would do nothing (dominance prune)",
        boards: [
            {
                label: "X spell: holds Mind Twist at an empty hand",
                reason: "at every X the discard finds an empty hand",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Mind Twist",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Swamp",
                            owner: "me",
                            zone: "battlefield",
                            count: 5,
                        },
                    ],
                },
                sole: { kind: "pass" },
                dropped: { kind: "cast-spell", card: "Mind Twist" },
            },
            {
                label: "revolt: Fatal Push never casts at mana value 4 with revolt off",
                reason: "without revolt it destroys mana value 2 or less, and the only target has 4",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    revolt: { me: false },
                    cards: [
                        { name: "Swamp", owner: "me", zone: "battlefield" },
                        { name: "Fatal Push", owner: "me", zone: "hand" },
                        {
                            name: "Hill Giant",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                },
                sole: { kind: "pass" },
                dropped: { kind: "cast-spell", card: "Fatal Push" },
            },
            {
                label: "graveyard-exile self-sacrifice artifact, both graveyards empty, in response to an unrelated opposing trigger: pass (issue #10219)",
                reason: "either target exiles nothing but the artifact itself",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Tormod's Crypt",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Quantum Riddler",
                            owner: "opp",
                            zone: "battlefield",
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    activePlayer: "opp",
                    priority: "me",
                    turn: 6,
                    landCount: 2,
                    libraryCount: 20,
                },
                setup: [
                    {
                        kind: "etb-trigger",
                        card: "Quantum Riddler",
                        controller: "opp",
                    },
                    // The active player passes on their own trigger: the bot now
                    // holds priority with it still on the stack (CR 117.3d).
                    { kind: "pass", seat: "opp" },
                ],
                sole: { kind: "pass" },
                dropped: { kind: "activate-ability", card: "Tormod's Crypt" },
            },
        ],
    },
    {
        mechanism:
            "the activation has nothing to act on this turn (futile-activation prune)",
        boards: [
            {
                label: "regeneration shield: one pending Nightscape Familiar shield is enough",
                reason: "the Bot's own shield is already on the stack, and a draw spell threatens nothing",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Nightscape Familiar",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        { name: "Swamp", owner: "me", zone: "battlefield" },
                        { name: "Swamp", owner: "me", zone: "battlefield" },
                        {
                            name: "Ancestral Recall",
                            owner: "opp",
                            zone: "hand",
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 4,
                    landCount: 0,
                    libraryCount: 20,
                    manaPool: { me: { B: 2 }, opp: { U: 1 } },
                },
                setup: [
                    { kind: "activate", card: "Nightscape Familiar" },
                    {
                        kind: "cast",
                        card: "Ancestral Recall",
                        by: "opp",
                        target: "opp",
                    },
                ],
                sole: { kind: "pass" },
                dropped: {
                    kind: "activate-ability",
                    card: "Nightscape Familiar",
                },
            },
            {
                label: "manland self-pump: declines to tap an animated Mishra's Factory to pump itself on its own turn",
                reason: "the pump taps the only body it could help, before it attacks",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                            animated: {
                                power: 2,
                                toughness: 2,
                                subtype: "Assembly-Worker",
                                additionalTypes: ["Artifact"],
                                duration: { phase: "end-of-turn" },
                            },
                        },
                    ],
                    phase: "BEGINNING_OF_COMBAT",
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                sole: { kind: "pass" },
                dropped: { kind: "activate-ability", card: "Mishra's Factory" },
            },
            {
                label: "manland self-pump: declines to tap an animated Mishra's Factory to pump itself on the opponent's turn",
                reason: "the pump taps the only body it could help, before it blocks",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                            animated: {
                                power: 2,
                                toughness: 2,
                                subtype: "Assembly-Worker",
                                additionalTypes: ["Artifact"],
                                duration: { phase: "end-of-turn" },
                            },
                        },
                    ],
                    phase: "BEGINNING_OF_COMBAT",
                    activePlayer: "opp",
                    priority: "me",
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                sole: { kind: "pass" },
                dropped: { kind: "activate-ability", card: "Mishra's Factory" },
            },
        ],
    },
    {
        mechanism: "the only payment is the source itself",
        boards: [
            {
                label: "sac outlet: does not activate at all when it is its own only victim",
                reason: "the whole payoff is on the creature the cost would sacrifice",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Fallen Angel",
                            owner: "me",
                            zone: "battlefield",
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 3,
                    landCount: 3,
                    libraryCount: 20,
                },
                sole: { kind: "pass" },
            },
        ],
    },
    {
        mechanism: "mana with nothing to spend it on is no move of its own",
        boards: [
            {
                label: "fast mana: keeps Black Lotus with nothing to cast",
                reason: "an empty hand spends no mana",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Black Lotus",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Plains",
                            owner: "me",
                            zone: "battlefield",
                            count: 2,
                        },
                    ],
                },
                sole: { kind: "pass" },
            },
            {
                label: "fast mana: leaves Mana Vault untapped with nothing to spend on",
                reason: "an empty hand spends no mana",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Mana Vault",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "battlefield",
                            count: 4,
                        },
                    ],
                },
                sole: { kind: "pass" },
            },
            {
                label: "fast mana: keeps Lion's Eye Diamond with a full hand of live cards",
                reason: "the crack discards the very cards its mana would cast",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Lion's Eye Diamond",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Plains",
                            owner: "me",
                            zone: "battlefield",
                            count: 2,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Hill Giant",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Serra Angel",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Shivan Dragon",
                            owner: "me",
                            zone: "hand",
                        },
                    ],
                },
                sole: { kind: "pass" },
            },
            {
                label: "doomed mana float: City of Traitors with no spender lets the sacrifice resolve (#8355)",
                reason: "{C}{C} and the new Forest do not pay the {3}{G} in hand",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "City of Traitors",
                            owner: "me",
                            zone: "battlefield",
                        },
                        { name: "Forest", owner: "me", zone: "hand" },
                        { name: "Giant Spider", owner: "me", zone: "hand" },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 4,
                    libraryCount: 20,
                },
                setup: [{ kind: "play-land", card: "Forest" }],
                sole: { kind: "pass" },
            },
            {
                label: "return-cost mana float: a Lair's trigger with no spender resolves untouched (#12210)",
                reason: "the floated {U} and one land do not pay the {2}{R} in hand",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Island", owner: "me", zone: "battlefield" },
                        {
                            name: "Crosis's Catacombs",
                            owner: "me",
                            zone: "hand",
                        },
                        { name: "Gray Ogre", owner: "me", zone: "hand" },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                },
                setup: [{ kind: "play-land", card: "Crosis's Catacombs" }],
                sole: { kind: "pass" },
            },
        ],
    },
    {
        mechanism:
            "the cast cannot be paid, or no rule permits it from that zone",
        boards: [
            {
                label: "escape: does not reach for it when the graveyard cannot pay the exile cost",
                reason: "the granted escape exiles three other cards and the graveyard holds two",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Underworld Breach",
                            owner: "me",
                            zone: "battlefield",
                        },
                        { name: "Mountain", owner: "me", zone: "battlefield" },
                        {
                            name: "Lightning Bolt",
                            owner: "me",
                            zone: "graveyard",
                        },
                        // TWO other cards where the granted cost demands three.
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "graveyard",
                            count: 2,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 6,
                    life: { me: 20, opp: 3 },
                    landCount: 0,
                    libraryCount: 20,
                },
                sole: { kind: "pass" },
            },
            {
                label: "graveyard-cast: does not reach for a Firebolt sitting in the library",
                reason: "flashback casts from the graveyard, one zone away",
                bot: "me",
                spec: {
                    // No cast-from-top permission is in play, so the library card is
                    // unreachable.
                    cards: [
                        { name: "Firebolt", owner: "me", zone: "library" },
                        ...MOUNTAINS_5,
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 6,
                    life: { me: 20, opp: 2 },
                    landCount: 0,
                    libraryCount: 20,
                },
                sole: { kind: "pass" },
            },
            {
                label: "burst mana: does NOT reach the two-mana kill off a ONE-mana source",
                reason: "one Mox makes one mana, the spell costs two",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mox Ruby",
                            owner: "me",
                            zone: "battlefield",
                            tapped: false,
                        },
                        { name: "Incinerate", owner: "me", zone: "hand" },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 3,
                    landCount: 0,
                    libraryCount: 20,
                    life: { me: 20, opp: 3 },
                },
                sole: { kind: "pass" },
            },
            {
                label: "assist NEGATIVE CONTROL: does not cast on the opponent's mana",
                reason: "the Bot's own six lands are one short, and it names no assisting player",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Magma Hellion", owner: "me", zone: "hand" },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 9,
                    landCount: 6,
                    libraryCount: 20,
                },
                sole: { kind: "pass" },
            },
        ],
    },
    {
        mechanism: "the window has one answer worth giving",
        boards: [
            {
                label: "pinned attack requirement: attacks the named player, never the planeswalker",
                reason: "the resolved trigger makes it attack the opponent, not their planeswalker",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Ursine Monstrosity",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Garruk Wildspeaker",
                            owner: "opp",
                            zone: "battlefield",
                            counters: { loyalty: 3 },
                        },
                    ],
                    phase: "BEGINNING_OF_COMBAT",
                    turn: 5,
                    landCount: 3,
                    libraryCount: 20,
                },
                setup: [
                    { kind: "phase-trigger" },
                    { kind: "resolve-top" },
                    { kind: "pass", seat: "me" },
                    { kind: "pass", seat: "opp" },
                ],
                sole: { kind: "declare-attackers", card: "Ursine Monstrosity" },
                also: {
                    claim: "aims no attacker at a planeswalker",
                    holds: (move) =>
                        move.kind === "declare-attackers" &&
                        move.attackerIds.length === 1 &&
                        Object.keys(move.attackTargets ?? {}).length === 0,
                },
            },
            {
                label: "raised target: answers its own Badgermole Cub earthbend trigger (#2283)",
                reason: "two interchangeable Forests of its own, and never the opponent's",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Badgermole Cub",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 3,
                    // Two lands per seat: the bot's own two are the legal targets
                    // (`controller: "you"`); the opponent's two are not.
                    landCount: 2,
                    libraryCount: 20,
                },
                setup: [{ kind: "etb-trigger", card: "Badgermole Cub" }],
                sole: { kind: "submit-target", target: "Forest" },
                also: {
                    claim: "submits a legal target that clears the raised selection",
                    holds: (move, state) =>
                        answersRaisedTargetLegally(move, state, "me"),
                },
            },
            {
                label: "categorised search: finds one land of EACH basic type, never two of one",
                reason: "one Forest and the Plains is the only maximal set of distinct types",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Gaea's Balance", owner: "me", zone: "hand" },
                        // Exactly the five lands the additional cost eats, and the
                        // mana for {3}{G} comes from those same five.
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "battlefield",
                            count: 5,
                        },
                        // The find pool: TWO Forests and ONE Plains, so the maximum
                        // matching is 2 and the two identically-valued Forests sit
                        // adjacent in the value ranking — the exact arrangement that
                        // makes the greedy "best set led by this card" prefix propose
                        // an illegal pair.
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "library",
                            count: 2,
                        },
                        { name: "Plains", owner: "me", zone: "library" },
                        // Filler both sides, explicit rather than `libraryCount`:
                        // the auto-refill seeds basics matching the board's colours,
                        // which would let a THIRD basic type in and quietly raise the
                        // matching. Craw Wurm answers no category, so the find pool
                        // stays exactly the three lands above — and both players have
                        // a library to draw from.
                        {
                            name: "Craw Wurm",
                            owner: "me",
                            zone: "library",
                            count: 15,
                        },
                        {
                            name: "Craw Wurm",
                            owner: "opp",
                            zone: "library",
                            count: 20,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    libraryCount: 0,
                },
                setup: [
                    { kind: "cast", card: "Gaea's Balance", by: "me" },
                    { kind: "resolve-top" },
                ],
                sole: {
                    kind: "resolution-choice",
                    cards: ["Forest", "Plains"],
                },
                also: {
                    claim: "is a legal categorised pick, as large as the offer",
                    holds: (move, state) => {
                        const head = state.pendingChoices?.[0];
                        if (
                            move.kind !== "resolution-choice" ||
                            !head?.categories
                        )
                            return false;
                        const owed =
                            typeof head.count === "number"
                                ? head.count
                                : head.count.max;
                        return (
                            move.cardInstanceIds.length === owed &&
                            isCategorizedPickLegal(
                                head.categories,
                                move.cardInstanceIds
                            )
                        );
                    },
                },
            },
            {
                label: "land search: Primeval Titan searches when it attacks",
                reason: "two more lands on the battlefield cost nothing, so the decline is dropped",
                bot: "me",
                spec: {
                    phase: "DECLARE_ATTACKERS",
                    turn: 6,
                    landCount: 0,
                    libraryCount: 10,
                    cards: [
                        {
                            name: "Primeval Titan",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "battlefield",
                            count: 6,
                        },
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "library",
                            count: 4,
                        },
                        { name: "Dryad Arbor", owner: "me", zone: "library" },
                        {
                            name: "Treetop Village",
                            owner: "me",
                            zone: "library",
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                },
                setup: [
                    {
                        kind: "declare-attackers",
                        cards: ["Primeval Titan"],
                        haltForDefenderResponse: true,
                    },
                    { kind: "pass", seat: "opp" },
                ],
                sole: { kind: "may-pay", accept: true },
            },
            {
                label: "strip: Thoughtseize takes the Shivan Dragon, not the Savannah Lions",
                reason: "a pick far below the best card is dropped",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Thoughtseize",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Swamp",
                            owner: "me",
                            zone: "battlefield",
                            count: 1,
                        },
                        {
                            name: "Shivan Dragon",
                            owner: "opp",
                            zone: "hand",
                        },
                        {
                            name: "Savannah Lions",
                            owner: "opp",
                            zone: "hand",
                        },
                        {
                            name: "Mountain",
                            owner: "opp",
                            zone: "battlefield",
                            count: 6,
                        },
                    ],
                },
                setup: [
                    {
                        kind: "cast",
                        card: "Thoughtseize",
                        target: "opp",
                    },
                    {
                        kind: "resolve-top",
                    },
                ],
                sole: { kind: "resolution-choice", card: "Shivan Dragon" },
            },
            {
                label: "strip: Thoughtseize never takes the Elves over the Serra Angel",
                reason: "a pick far below the best card is dropped",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Thoughtseize",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Swamp",
                            owner: "me",
                            zone: "battlefield",
                            count: 1,
                        },
                        {
                            name: "Serra Angel",
                            owner: "opp",
                            zone: "hand",
                        },
                        {
                            name: "Llanowar Elves",
                            owner: "opp",
                            zone: "hand",
                        },
                        {
                            name: "Forest",
                            owner: "opp",
                            zone: "hand",
                        },
                        {
                            name: "Plains",
                            owner: "opp",
                            zone: "battlefield",
                            count: 4,
                        },
                    ],
                },
                setup: [
                    {
                        kind: "cast",
                        card: "Thoughtseize",
                        target: "opp",
                    },
                    {
                        kind: "resolve-top",
                    },
                ],
                sole: { kind: "resolution-choice", card: "Serra Angel" },
            },
            {
                label: "Hand-sought name: Cabal Therapy names a nonland card of the known decklist",
                reason: "the target's hand, visible on this board, holds one card whose name is legal",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Swamp", owner: "me", zone: "battlefield" },
                        { name: "Cabal Therapy", owner: "me", zone: "hand" },
                        // The enumeration reads this hand as it lies, not the decklist:
                        // only a determinized world re-derives it.
                        { name: "Lightning Bolt", owner: "opp", zone: "hand" },
                        { name: "Island", owner: "opp", zone: "hand" },
                        { name: "Island", owner: "opp", zone: "hand" },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 4,
                    landCount: 0,
                    libraryCount: 20,
                },
                setup: [
                    { kind: "cast", card: "Cabal Therapy", target: "opp" },
                    { kind: "resolve-top" },
                ],
                deckKnowledge: [
                    {
                        seat: "opp",
                        cards: [
                            "Lightning Bolt",
                            "Lightning Bolt",
                            "Lightning Bolt",
                            "Lightning Bolt",
                            "Counterspell",
                            "Counterspell",
                            "Counterspell",
                            "Counterspell",
                            "Island",
                            "Island",
                            "Island",
                            "Island",
                        ],
                    },
                ],
                sole: { kind: "name-card" },
                also: {
                    claim: "names the nonland card of the hand",
                    holds: (move) => namesOneOf(move, ["Lightning Bolt"]),
                },
            },
        ],
    },
    {
        mechanism:
            "a mana ability is offered on its own only when the mana has a use",
        boards: [
            {
                label: "fast mana: keeps Lion's Eye Diamond with a full hand of live cards",
                reason: "cracking the Diamond discards every card its mana could cast",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        {
                            name: "Lion's Eye Diamond",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Plains",
                            owner: "me",
                            zone: "battlefield",
                            count: 2,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Hill Giant",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Serra Angel",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Shivan Dragon",
                            owner: "me",
                            zone: "hand",
                        },
                    ],
                },
                sole: { kind: "pass" },
            },
        ],
    },
];

/** The board of `label` in `groups`; throws on an unknown one. */
export function boardOf<B extends PositionBoard>(
    groups: BoardGroup<B>[],
    label: string
): B {
    const found = groups
        .flatMap((g) => g.boards)
        .find((b) => b.label === label);
    if (!found) throw new Error(`No board "${label}"`);
    return found;
}

/** The sole-move board of `label`; throws on an unknown one. */
export function soleMoveBoard(label: string): SoleMoveBoard {
    return boardOf(SOLE_MOVE_BOARDS, label);
}
