// Bot enumeration of a cast whose targets depend on the gift's promise
// (CR 702.174m). One variant per promise decision, each announcing exactly the
// targets `announceCast` opens for it: the promised variant may name the
// artifact, the unpromised one may not.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards";
import { giftCost, giftSpellOps } from "../../cards/abilities/gift";
import type { CardDefinition } from "../../cards/types";
import { ankhOfMishra } from "../../cards/sets/lea/colorless.cards";
import { enumerateMoves, type Move } from "../moves";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const BOUNCE: CardDefinition = {
    id: "3a0e1b52-7a66-4f2b-9d57-10348a000011",
    name: "Gift Bounce Probe",
    rarity: "uncommon",
    oracleText: "Gift a card",
    manaCost: {},
    types: ["Instant"],
    kickers: [giftCost("card")],
    targetRequirement: { type: "Creature", count: 1, controller: "opponent" },
    kickedTargetRequirement: {
        type: ["Artifact", "Creature", "Enchantment", "Planeswalker"],
        count: 1,
        excludeTypes: ["Land"],
        controller: "opponent",
    },
    effects: [
        ...giftSpellOps("card"),
        { op: "moveZone", target: { target: 0 }, to: "hand" },
    ],
};

const GATED: CardDefinition = {
    ...BOUNCE,
    id: "3a0e1b52-7a66-4f2b-9d57-10348a000012",
    targetRequirement: undefined,
    kickedTargetRequirement: undefined,
    additionalTargetRequirements: [
        { type: "Creature", count: 1, announcedOnlyIfKicked: true },
    ],
};

type CastMove = Extract<Move, { kind: "cast-spell" }>;

function castTargets(def: CardDefinition): {
    promised: string[][];
    unpromised: string[][];
} {
    const onBoard = (id: string, name: string) =>
        makeInstance(id, { id: name, controllerId: "p2", ownerId: "p2" });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(def.id, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    onBoard(ankhOfMishra().id, "ankh"),
                    onBoard(grizzlyBears().id, "bears"),
                ],
            }),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    const moves = enumerateMoves(state, "p1").filter(
        (m): m is CastMove =>
            m.kind === "cast-spell" && m.cardInstanceId === "probe"
    );
    const of = (paid: boolean) =>
        moves
            .filter((m) => (m.kickerPayments?.gift ?? 0) > 0 === paid)
            .map((m) => m.targets.map((t) => t.id))
            .sort();
    return { promised: of(true), unpromised: of(false) };
}

describe("Bot enumeration follows the gift's promise (CR 702.174m)", () => {
    it("swaps the requirement on the promised variant alone", () => {
        withTemporaryDefinition(BOUNCE, () => {
            expect(castTargets(BOUNCE)).toEqual({
                promised: [["ankh"], ["bears"]],
                unpromised: [["bears"]],
            });
        });
    });

    it("opens a gated group on the promised variant alone", () => {
        withTemporaryDefinition(GATED, () => {
            expect(castTargets(GATED)).toEqual({
                promised: [["bears"]],
                unpromised: [[]],
            });
        });
    });
});

// The promise WIDENS the group: "up to two target creature cards …, instead up
// to three" — the bound of every member is the same on both sides.
const GROUP_RETURN: CardDefinition = {
    id: "3a0e1b52-7a66-4f2b-9d57-146740000013",
    name: "Gift Group Return Probe",
    rarity: "uncommon",
    oracleText: "Gift a card",
    manaCost: {},
    types: ["Sorcery"],
    kickers: [giftCost("card")],
    targetRequirement: {
        type: "Creature",
        count: { min: 0, max: 2 },
        zone: "graveyard",
        controller: "you",
        mvFilter: { max: 2 },
    },
    kickedTargetRequirement: {
        type: "Creature",
        count: { min: 0, max: 3 },
        zone: "graveyard",
        controller: "you",
        mvFilter: { max: 2 },
    },
    effects: [
        ...giftSpellOps("card"),
        {
            op: "forEach",
            select: { set: "targets", zone: "graveyard" },
            simultaneous: true,
            effects: [
                { op: "moveZone", target: { ref: "$each" }, to: "battlefield" },
            ],
        },
    ],
};

describe("a promised gift changes the number of targets (CR 702.174m, CR 601.2c)", () => {
    it("the promised cast may name three cards, the unpromised one two", () => {
        withTemporaryDefinition(GROUP_RETURN, () => {
            const card = (
                defId: string,
                id: string,
                zone: "hand" | "graveyard"
            ) =>
                makeInstance(defId, {
                    id,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone,
                });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        hand: [card(GROUP_RETURN.id, "probe", "hand")],
                        graveyard: ["b1", "b2", "b3"].map((id) =>
                            card(grizzlyBears().id, id, "graveyard")
                        ),
                    }),
                    makePlayer("p2"),
                ],
                phase: "PRECOMBAT_MAIN",
                activePlayerId: "p1",
                priorityPlayerId: "p1",
            });
            const widest = (paid: boolean) =>
                Math.max(
                    ...enumerateMoves(state, "p1")
                        .filter(
                            (m): m is CastMove =>
                                m.kind === "cast-spell" &&
                                m.cardInstanceId === "probe" &&
                                (m.kickerPayments?.gift ?? 0) > 0 === paid
                        )
                        .map((m) => m.targets.length)
                );
            expect(widest(true)).toBe(3);
            expect(widest(false)).toBe(2);
        });
    });
});
