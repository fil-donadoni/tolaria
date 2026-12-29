// Positions with several root moves in which the claim is the CANDIDATE LIST:
// which moves the Bot is offered, which it never is, and which the rollout
// policy marks as wasted. No search runs over them, and nothing here says which
// offered move is the best one: that is a blade entry's claim. Tests of a
// mechanism read its board from here by label.

import type { GameState } from "../../state";
import type { Move } from "../../moves";
import {
    FORCED_SACRIFICE_BOARD,
    answersRaisedTargetLegally,
    namesCardInHand,
    sacrificeKeepsOrder,
} from "../blade/scenarioPredicates";
import type { MoveMatcher } from "../blade/types";
import {
    boardOf,
    type BoardGroup,
    type MoveClaim,
    type PositionBoard,
} from "./soleMoveBoards.helper";

/** At least one root move matches `move` (and `where`). */
export type OfferedMove = {
    move: MoveMatcher;
    /** What the matcher cannot say about it. */
    where?: MoveClaim;
    /** What `isDiscouragedRolloutMove` says of every such move. */
    rollout?: "free" | "discouraged";
};

export type CandidateBoard = PositionBoard & {
    offered: OfferedMove[];
    /** Never enumerated: not a legal move, or not one the Bot is shown. */
    withheld?: MoveMatcher[];
    /** Enumerated, then dropped from the root as useless. */
    pruned?: MoveMatcher[];
    /** True of every root move. */
    each?: MoveClaim;
    /** What makes the board the position its label names. */
    position?: { claim: string; holds: (state: GameState) => boolean };
};

const answersLegally: MoveClaim = {
    claim: "submits a legal target that clears the raised selection",
    holds: (move, state) => answersRaisedTargetLegally(move, state, "me"),
};

const byEmerge: MoveClaim = {
    claim: "the cast pays the emerge cost",
    holds: (move) =>
        move.kind === "cast-spell" && move.alternativeCostId === "emerge",
};

/** The creature that already attacked this turn is untapped in the second
 *  combat (CR 702.20b). */
function secondCombatWithVigilantAttacker(state: GameState): boolean {
    const attacker = state.players[0].battlefield.find(
        (c) => c.hasAttackedThisTurn
    );
    return (
        state.phase === "DECLARE_ATTACKERS" &&
        state.extraCombatsThisTurn === 1 &&
        attacker !== undefined &&
        !attacker.isTapped
    );
}

const namesAnother = (move: Move): boolean =>
    move.kind === "activate-ability" &&
    move.targets.some((t) => t.id !== move.cardInstanceId);

export const CANDIDATE_BOARDS: BoardGroup<CandidateBoard>[] = [
    {
        mechanism: "the whole cost decides whether the cast exists",
        boards: [
            {
                label: "emerge beside Drought's tax: the cast is offered when both can be paid",
                reason: "the Moxes pay {B}{B} after the emerge reduction and the two Swamps pay the tax",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Crabomination", owner: "me", zone: "hand" },
                        { name: "Drought", owner: "me", zone: "battlefield" },
                        {
                            name: "Triskelion",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Mox Jet",
                            owner: "me",
                            zone: "battlefield",
                            count: 2,
                        },
                        {
                            name: "Swamp",
                            owner: "me",
                            zone: "battlefield",
                            count: 2,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 6,
                    landCount: 0,
                    libraryCount: 20,
                },
                offered: [
                    {
                        move: { kind: "cast-spell", card: "Crabomination" },
                        where: byEmerge,
                    },
                ],
            },
            {
                label: "emerge beside Drought's tax: the cast is withheld when the Swamps fall short",
                reason: "the mana is there and the tax is one Swamp short",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Crabomination", owner: "me", zone: "hand" },
                        { name: "Drought", owner: "me", zone: "battlefield" },
                        {
                            name: "Triskelion",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Mox Jet",
                            owner: "me",
                            zone: "battlefield",
                            count: 2,
                        },
                        { name: "Swamp", owner: "me", zone: "battlefield" },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 6,
                    landCount: 0,
                    libraryCount: 20,
                },
                offered: [{ move: { kind: "pass" } }],
                withheld: [{ kind: "cast-spell", card: "Crabomination" }],
            },
            {
                label: "land: pays with the Plains and keeps Library of Alexandria untapped",
                reason: "the Library makes only {C}, so the Plains pays {W}",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    landsPlayed: {
                        me: 1,
                    },
                    cards: [
                        {
                            name: "Library of Alexandria",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Plains",
                            owner: "me",
                            zone: "battlefield",
                        },
                        {
                            name: "Savannah Lions",
                            owner: "me",
                            zone: "hand",
                        },
                        {
                            name: "Forest",
                            owner: "me",
                            zone: "hand",
                            count: 6,
                        },
                    ],
                },
                offered: [
                    {
                        move: {
                            kind: "cast-spell",
                            card: "Savannah Lions",
                            taps: ["Plains"],
                        },
                    },
                ],
                withheld: [
                    {
                        kind: "cast-spell",
                        card: "Savannah Lions",
                        taps: ["Library of Alexandria"],
                    },
                ],
            },
        ],
    },
    {
        mechanism: "a target the spell may not have, or gains nothing from",
        boards: [
            {
                label: "flagbearer: cannot bolt the face for lethal past a Standard Bearer",
                reason: "a player choosing targets must choose the Flagbearer if able, so the lethal face is no target",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Lightning Bolt", owner: "me", zone: "hand" },
                        { name: "Mountain", owner: "me", zone: "battlefield" },
                        {
                            name: "Standard Bearer",
                            owner: "opp",
                            zone: "battlefield",
                        },
                    ],
                    life: { opp: 3 },
                    phase: "PRECOMBAT_MAIN",
                    turn: 3,
                    libraryCount: 20,
                },
                offered: [
                    {
                        move: {
                            kind: "cast-spell",
                            card: "Lightning Bolt",
                            target: "Standard Bearer",
                        },
                    },
                ],
                withheld: [
                    {
                        kind: "cast-spell",
                        card: "Lightning Bolt",
                        target: "opp",
                    },
                    {
                        kind: "cast-spell",
                        card: "Lightning Bolt",
                        target: "me",
                    },
                ],
            },
            {
                label: "domain burn: Tribal Flames never aims at toughness above X",
                reason: "three basic land types deal 3, and the Angel has toughness 4",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    cards: [
                        { name: "Mountain", owner: "me", zone: "battlefield" },
                        { name: "Forest", owner: "me", zone: "battlefield" },
                        { name: "Plains", owner: "me", zone: "battlefield" },
                        { name: "Tribal Flames", owner: "me", zone: "hand" },
                        {
                            name: "Serra Angel",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                },
                offered: [
                    {
                        move: {
                            kind: "cast-spell",
                            card: "Tribal Flames",
                            target: "opp",
                        },
                    },
                ],
                pruned: [
                    {
                        kind: "cast-spell",
                        card: "Tribal Flames",
                        target: "Serra Angel",
                    },
                ],
            },
            {
                label: "delirium: Unholy Heat never aims at toughness 3 or more with delirium off",
                reason: "three card types in the graveyard are one short of delirium: 2 damage, plus 1 in a block, at toughness 4",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 5,
                    landCount: 0,
                    libraryCount: 20,
                    life: { me: 20, opp: 1 },
                    cards: [
                        { name: "Mountain", owner: "me", zone: "battlefield" },
                        {
                            name: "Mons's Goblin Raiders",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        { name: "Unholy Heat", owner: "me", zone: "hand" },
                        { name: "Mountain", owner: "me", zone: "graveyard" },
                        {
                            name: "Lightning Bolt",
                            owner: "me",
                            zone: "graveyard",
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "me",
                            zone: "graveyard",
                        },
                        {
                            name: "Serra Angel",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                },
                offered: [{ move: { kind: "pass" } }],
                pruned: [
                    {
                        kind: "cast-spell",
                        card: "Unholy Heat",
                        target: "Serra Angel",
                    },
                ],
            },
        ],
    },
    {
        mechanism:
            "a target selection the engine raised has an answer, and only legal ones",
        boards: [
            {
                label: "raised target: answers its own Flickerwisp ETB trigger (#2283)",
                reason: "any other permanent on either side, never the source and never nothing",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Flickerwisp",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        // A second legal permanent (plus the lands `landCount` adds),
                        // so the requirement admits a REAL choice — with exactly one
                        // legal target the engine auto-selects and the bot is never
                        // asked, which is why this class stayed invisible for so long.
                        {
                            name: "Hill Giant",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 3,
                    landCount: 1,
                    libraryCount: 20,
                },
                setup: [{ kind: "etb-trigger", card: "Flickerwisp" }],
                offered: [
                    { move: { kind: "submit-target", target: "Hill Giant" } },
                    { move: { kind: "submit-target", target: "Plains" } },
                ],
                withheld: [
                    { kind: "submit-target", target: "Flickerwisp" },
                    { kind: "pass" },
                ],
                each: answersLegally,
            },
            {
                label: "raised target: answers its own Skyclave Apparition ETB trigger (up to one, mv-filtered) (#2384)",
                reason: "the decline, or an opposing nonland permanent of mana value 4 or less",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Skyclave Apparition",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        // TWO legal targets, so the requirement admits a REAL choice
                        // (with exactly one the engine auto-selects and the bot is
                        // never asked — the reason this class stayed invisible).
                        {
                            name: "Hypnotic Specter",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        // ILLEGAL by mana value (6 > 4). A submission naming it is
                        // rejected server-side, so the enumerator must not offer it.
                        {
                            name: "Shivan Dragon",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 3,
                    // Lands on both sides — excluded by `excludeTypes: "Land"`, so they
                    // are the negative control for that leg of the filter stack.
                    landCount: 2,
                    libraryCount: 20,
                },
                setup: [{ kind: "etb-trigger", card: "Skyclave Apparition" }],
                offered: [
                    {
                        move: { kind: "submit-target" },
                        where: {
                            claim: "declines",
                            holds: (move) =>
                                move.kind === "submit-target" &&
                                move.targets.length === 0,
                        },
                    },
                    {
                        move: {
                            kind: "submit-target",
                            target: "Hypnotic Specter",
                        },
                    },
                    {
                        move: {
                            kind: "submit-target",
                            target: "Grizzly Bears",
                        },
                    },
                ],
                withheld: [
                    { kind: "submit-target", target: "Shivan Dragon" },
                    { kind: "submit-target", target: "Skyclave Apparition" },
                    { kind: "submit-target", target: "Plains" },
                ],
                each: answersLegally,
            },
        ],
    },
    {
        mechanism:
            "a land's animation is wasted when the body cannot fight this turn",
        boards: [
            {
                label: "manland animation: keeps animating a Mishra's Factory that is not summoning sick",
                reason: "the untapped body can attack in the combat that is starting",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                        },
                    ],
                    phase: "BEGINNING_OF_COMBAT",
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-animate",
                        },
                        rollout: "free",
                    },
                ],
            },
            {
                label: "extra combat: animates Mishra's Factory at end of combat when an extra combat is owed (CR 500.8)",
                reason: "the combat is over, but another one follows it",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                        },
                    ],
                    phase: "END_OF_COMBAT",
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                setup: [{ kind: "extra-combat", haltAfterGrant: true }],
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-animate",
                        },
                        rollout: "free",
                    },
                ],
                position: {
                    claim: "an extra combat is owed",
                    holds: (state) => state.extraPhases?.length === 1,
                },
            },
            {
                label: "manland animation: keeps animating a summoning-sick Mishra's Factory on the opponent's turn",
                reason: "summoning sickness stops an attack, not a block",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: true,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "DECLARE_ATTACKERS",
                    activePlayer: "opp",
                    priority: "me",
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                setup: [
                    {
                        kind: "declare-attackers",
                        haltForDefenderResponse: true,
                    },
                ],
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-animate",
                        },
                        rollout: "free",
                    },
                ],
            },
            {
                label: "manland animation: declines a tapped Mishra's Factory on the opponent's turn",
                reason: "the same declared attack, and a tapped body blocks nothing",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                            tapped: true,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "DECLARE_ATTACKERS",
                    activePlayer: "opp",
                    priority: "me",
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                setup: [
                    {
                        kind: "declare-attackers",
                        haltForDefenderResponse: true,
                    },
                ],
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-animate",
                        },
                        rollout: "discouraged",
                    },
                ],
            },
            {
                label: "manland animation: declines when Mishra's Factory is the only source that could pay",
                reason: "the payment taps the very body it buys",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                        },
                    ],
                    phase: "BEGINNING_OF_COMBAT",
                    turn: 3,
                    landCount: 0,
                    libraryCount: 20,
                },
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-animate",
                            taps: ["Mishra's Factory"],
                        },
                        rollout: "discouraged",
                    },
                ],
            },
            {
                label: "manland animation: pays with the other land, leaving Mishra's Factory untapped",
                reason: "one more land pays, and the body stays untapped",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Mishra's Factory",
                            owner: "me",
                            zone: "battlefield",
                        },
                    ],
                    phase: "BEGINNING_OF_COMBAT",
                    turn: 3,
                    landCount: 1,
                    libraryCount: 20,
                },
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-animate",
                            taps: ["Plains"],
                        },
                        rollout: "free",
                    },
                ],
                withheld: [
                    {
                        kind: "activate-ability",
                        card: "Mishra's Factory",
                        ability: "mishras-factory-animate",
                        taps: ["Mishra's Factory"],
                    },
                ],
            },
            {
                label: "manland self-pump: pumping ANOTHER Assembly-Worker stays available",
                reason: "the tapped Factory pumps a body that is fighting",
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
                        {
                            name: "Hill Giant",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "DECLARE_BLOCKERS",
                    activePlayer: "opp",
                    priority: "me",
                    combat: {
                        attackers: ["Hill Giant"],
                        confirmed: true,
                        blockers: [
                            { blocker: "Mishra's Factory", blocking: [0] },
                        ],
                        blockersConfirmed: true,
                    },
                    turn: 3,
                    landCount: 2,
                    libraryCount: 20,
                },
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Mishra's Factory",
                            ability: "mishras-factory-pump",
                        },
                        where: {
                            claim: "pumps the other Factory",
                            holds: namesAnother,
                        },
                        rollout: "free",
                    },
                ],
            },
        ],
    },
    {
        mechanism: "nothing in the position withholds the move",
        boards: [
            {
                label: "discriminating pair: may adapt Emperor of Bones in main 1 with no creature card in any graveyard",
                reason: "no graveyard holds a creature card to wait for, so Adapt now and holding it are both right",
                bot: "me",
                spec: {
                    phase: "PRECOMBAT_MAIN",
                    turn: 17,
                    landCount: 0,
                    libraryCount: 20,
                    life: { me: 14, opp: 14 },
                    cards: [
                        {
                            name: "Swamp",
                            owner: "me",
                            zone: "battlefield",
                            count: 5,
                        },
                        {
                            name: "Emperor of Bones",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Grief",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Thoughtseize",
                            owner: "me",
                            zone: "graveyard",
                        },
                        {
                            name: "Inquisition of Kozilek",
                            owner: "me",
                            zone: "graveyard",
                        },
                        {
                            name: "Fatal Push",
                            owner: "me",
                            zone: "graveyard",
                            count: 2,
                        },
                        {
                            name: "Polluted Delta",
                            owner: "me",
                            zone: "graveyard",
                        },
                        {
                            name: "Faithful Mending",
                            owner: "opp",
                            zone: "graveyard",
                        },
                        {
                            name: "Faithful Mending",
                            owner: "opp",
                            zone: "graveyard",
                            count: 2,
                        },
                        {
                            name: "Goryo's Vengeance",
                            owner: "opp",
                            zone: "graveyard",
                        },
                        {
                            name: "Polluted Delta",
                            owner: "opp",
                            zone: "graveyard",
                        },
                        {
                            name: "Solitude",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                        },
                        {
                            name: "Plains",
                            owner: "opp",
                            zone: "battlefield",
                            count: 5,
                        },
                    ],
                },
                offered: [
                    {
                        move: {
                            kind: "activate-ability",
                            card: "Emperor of Bones",
                            ability: "emperor-of-bones-adapt",
                        },
                    },
                    { move: { kind: "pass" } },
                ],
            },
            {
                label: "extra combat: does not stall in the second combat phase (CR 500.8)",
                reason: "vigilance left the creature that attacked untapped",
                bot: "me",
                spec: {
                    cards: [
                        {
                            name: "Ardent Soldier",
                            owner: "me",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                        {
                            name: "Grizzly Bears",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "DECLARE_ATTACKERS",
                    turn: 5,
                    libraryCount: 20,
                },
                setup: [
                    { kind: "declare-attackers", cards: ["Ardent Soldier"] },
                    { kind: "extra-combat" },
                ],
                position: {
                    claim: "the second combat, its attacker untapped",
                    holds: secondCombatWithVigilantAttacker,
                },
                offered: [
                    {
                        move: {
                            kind: "declare-attackers",
                            card: "Ardent Soldier",
                        },
                    },
                ],
            },
        ],
    },
    {
        mechanism: "every answer to the choice keeps the rule",
        boards: [
            {
                label: "Hand-sought name: Cabal Therapy names a card from the hand a reveal showed",
                reason: "the reveal showed two nonland cards; the decklist-only name is no answer",
                bot: "me",
                spec: {
                    cards: [
                        { name: "Swamp", owner: "me", zone: "battlefield" },
                        { name: "Cabal Therapy", owner: "me", zone: "hand" },
                        { name: "Counterspell", owner: "opp", zone: "hand" },
                        { name: "Lightning Bolt", owner: "opp", zone: "hand" },
                        { name: "Island", owner: "opp", zone: "hand" },
                    ],
                    phase: "PRECOMBAT_MAIN",
                    turn: 4,
                    landCount: 0,
                    libraryCount: 20,
                },
                setup: [
                    { kind: "reveal-hand", of: "opp" },
                    { kind: "cast", card: "Cabal Therapy", target: "opp" },
                    { kind: "resolve-top" },
                ],
                deckKnowledge: [
                    {
                        seat: "opp",
                        cards: [
                            "Counterspell",
                            "Lightning Bolt",
                            "Ancestral Recall",
                            "Ancestral Recall",
                            "Island",
                            "Island",
                        ],
                    },
                ],
                offered: [{ move: { kind: "name-card" } }],
                each: {
                    claim: "names a card of the revealed hand",
                    holds: (move, state) => namesCardInHand(move, state, "opp"),
                },
            },
            {
                label: "annihilator pair: rocks before creatures, basics before the dual, no lethal",
                reason: "six permanents go: the two rocks before any creature, the dual after every basic",
                bot: "me",
                spec: {
                    cards: [
                        ...FORCED_SACRIFICE_BOARD,
                        {
                            name: "Emrakul, the Aeons Torn",
                            owner: "opp",
                            zone: "battlefield",
                            summoningSick: false,
                        },
                    ],
                    phase: "DECLARE_ATTACKERS",
                    turn: 9,
                    landCount: 0,
                    libraryCount: 20,
                    activePlayer: "opp",
                    life: { me: 40, opp: 20 },
                },
                setup: [
                    {
                        kind: "declare-attackers",
                        haltForDefenderResponse: true,
                    },
                    { kind: "resolve-top" },
                ],
                offered: [{ move: { kind: "resolution-choice" } }],
                each: {
                    claim: "gives both rocks, and the dual only with the four Islands",
                    holds: (move, state) =>
                        sacrificeKeepsOrder(move, state, {
                            gives: ["Sol Ring", "Talisman of Curiosity"],
                            keeps: [],
                            dual: "Hedge Maze",
                            basic: "Island",
                            basicsInPool: 4,
                        }),
                },
            },
        ],
    },
];

/** The board of `label`; throws on an unknown one. */
export function candidateBoard(label: string): CandidateBoard {
    return boardOf(CANDIDATE_BOARDS, label);
}
