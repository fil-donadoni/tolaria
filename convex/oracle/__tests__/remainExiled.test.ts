// "At the beginning of the next end step, if any of those cards remain
// exiled, …" — the delayed trigger behind an impulse grant of several cards
// (CR 603.7a + CR 603.7c), issue #14502.
//
// Three layers:
//
//  1. The GOLDEN over the one corpus card printing the accepted form, whole
//     card compiled: Glimpse the Impossible. The delayed body is a `moveZone`
//     and a `createToken`, both covered by their Ops' own tests, so it needs
//     no `GOLDEN_FIXTURES` row.
//  2. The plural "You may play those cards this turn." the construct stands
//     on, probed on a synthetic spell.
//  3. REFUSALS — the neighbours the rule does not read stay `unparsed`
//     (fail-closed, ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { sortKeys } from "../gates";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const GLIMPSE_TEXT =
    'Exile the top three cards of your library. You may play those cards this turn. At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create a 0/1 colorless Eldrazi Spawn creature token for each card put into your graveyard this way. Those tokens have "Sacrifice this token: Add {C}."';

const SPAWN = {
    name: "Eldrazi Spawn",
    types: ["Creature"],
    subtypes: ["Eldrazi", "Spawn"],
    power: 0,
    toughness: 1,
    colors: [],
    activatedAbilities: [
        {
            id: "eldrazi-spawn-token-ability",
            oracleText: "Sacrifice this token: Add {C}.",
            cost: { sacrifice: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
    ],
};

function probe(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{2}{R}",
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

describe("the cards that remain exiled at the next end step (CR 603.7a + CR 603.7c)", () => {
    it("Glimpse the Impossible compiles ready, whole card", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "7b70696e-b09e-4bc9-8438-d31075d78c0c",
                name: "Glimpse the Impossible",
                manaCost: "{2}{R}",
                typeLine: "Sorcery",
                oracleText: GLIMPSE_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Glimpse the Impossible",
                oracleText: GLIMPSE_TEXT,
                manaCost: { X: 2, R: 1 },
                types: ["Sorcery"],
                effects: [
                    {
                        op: "exileTopOfLibrary",
                        player: "controller",
                        count: 3,
                        bindAll: "$exiled1",
                    },
                    {
                        op: "grantCastFromExile",
                        card: { ref: "$exiled1" },
                        player: "controller",
                        window: "this-turn",
                        includesLand: true,
                    },
                    {
                        op: "delayedTrigger",
                        timing: "next-end-step",
                        oracleText:
                            'At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create a 0/1 colorless Eldrazi Spawn creature token for each card put into your graveyard this way. Those tokens have "Sacrifice this token: Add {C}."',
                        capture: {
                            $exiled: {
                                select: { set: "bound", ref: "$exiled1" },
                            },
                        },
                        effects: [
                            {
                                op: "moveZone",
                                cards: { ref: "$exiled" },
                                player: "controller",
                                from: "exile",
                                to: "graveyard",
                                bindCount: "$moved",
                            },
                            {
                                op: "createToken",
                                token: SPAWN,
                                controller: "controller",
                                count: { ref: "$moved" },
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("exile the top, then play those cards this turn (CR 601.2 + CR 305.1 + CR 608.2c)", () => {
    it("the plural referent in the trailing this-turn window", () => {
        const outcome = probe(
            "Exile the top two cards of your library. You may play those cards this turn."
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([
            {
                op: "exileTopOfLibrary",
                player: "controller",
                count: 2,
                bindAll: "$exiled1",
            },
            {
                op: "grantCastFromExile",
                card: { ref: "$exiled1" },
                player: "controller",
                window: "this-turn",
                includesLand: true,
            },
        ]);
    });
});

describe("the cards that remain exiled — refusals (fail-closed)", () => {
    const EXILE = "Exile the top three cards of your library.";
    const PLAY = "You may play those cards this turn.";
    const TOKENS = 'Those tokens have "Sacrifice this token: Add {C}."';
    const DELAYED =
        "At the beginning of the next end step, if any of those cards remain exiled, ";
    const SPAWN_TAIL =
        "then create a 0/1 colorless Eldrazi Spawn creature token for each card put into your graveyard this way.";

    it.each([
        // Storybook Ride's route: an ordering choice the body does not make
        `${EXILE} ${PLAY} ${DELAYED}put them on the bottom of your library in any order.`,
        // Mnemonic Betrayal's route, behind an exile of no library
        `${EXILE} ${PLAY} ${DELAYED}return them to their owners' graveyards.`,
        // the route alone: a form no card prints
        `${EXILE} ${PLAY} ${DELAYED}put them into your graveyard.`,
        // "those cards" with no impulse grant before it
        `${EXILE} ${DELAYED}put them into your graveyard, ${SPAWN_TAIL} ${TOKENS}`,
        // an exile of one card names no "those cards"
        `Exile the top card of your library. You may play that card this turn. ${DELAYED}put them into your graveyard, ${SPAWN_TAIL} ${TOKENS}`,
        // a window other than this turn: the permission outlives the trigger
        `${EXILE} Until the end of your next turn, you may play those cards. ${DELAYED}put them into your graveyard, ${SPAWN_TAIL} ${TOKENS}`,
        // a count other than one token per card
        `${EXILE} ${PLAY} ${DELAYED}put them into your graveyard, then create two 0/1 colorless Eldrazi Spawn creature tokens for each card put into your graveyard this way. ${TOKENS}`,
        // "Those tokens" with no token creation before it
        `${EXILE} ${PLAY} ${TOKENS}`,
        // a timing other than the next end step
        `${EXILE} ${PLAY} At the beginning of your next upkeep, if any of those cards remain exiled, put them into your graveyard, ${SPAWN_TAIL} ${TOKENS}`,
    ])("%s", (text) => {
        expect(probe(text).state).toBe("unparsed");
    });
});
