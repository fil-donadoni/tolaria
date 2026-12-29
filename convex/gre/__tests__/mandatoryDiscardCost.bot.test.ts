// Bot visibility for a MANDATORY fixed-count discard additional cost (issue
// #15171): "As an additional cost to cast this spell, discard a card".
//
// CR 601.2b / 601.2h — the cost is paid as the spell is cast, and the cast card
// itself is never one of the discarded cards. The search must charge it on
// BOTH sandboxes — `applyMoveForSearch` (the greedy/dominance sandbox) and
// `applyMoveInSearch` (the ISMCTS tree) are separate code paths — or the Bot
// counts a card it will not have. A single discarded card is also recorded on
// the stack item, as the live commit records it, so a script that asks about
// "the discarded card" (`costVictimMatchesFilter`) reads the real answer.

import { describe, it, expect } from "vitest";
import { enumerateMoves } from "../moves";
import { applyMoveForSearch } from "../applyMove";
import { applyMoveInSearch } from "../search";
import {
    getPlayer,
    resolveTopOfStack,
    type GameState,
    type CardInstanceState,
} from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { lightningBolt } from "../../cards/sets/lea/index.cards";
import { getCardByName } from "../../cards/index";

const MOUNTAIN = getCardByName("Mountain").id;

/** p1 holds `spell` plus the given spare cards, with two untapped Mountains
 *  and `{R}{R}` floating; each player has a library to draw from. */
function board(spellName: string, spares: CardInstanceState[]): GameState {
    const spell = makeInstance(getCardByName(spellName).id, {
        id: "spell",
        zone: "hand",
        controllerId: "p1",
        ownerId: "p1",
    });
    const lands = Array.from({ length: 2 }, (_, i) =>
        makeInstance(MOUNTAIN, {
            id: `mountain${i}`,
            zone: "battlefield",
            controllerId: "p1",
            ownerId: "p1",
        })
    );
    const library = (owner: string) =>
        Array.from({ length: 5 }, (_, i) =>
            makeInstance(MOUNTAIN, {
                id: `${owner}-lib${i}`,
                zone: "library",
                controllerId: owner,
                ownerId: owner,
            })
        );
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [spell, ...spares],
                battlefield: lands,
                library: library("p1"),
                manaPool: { R: 2 },
            }),
            makePlayer("p2", { library: library("p2") }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

function spare(i: number, cardId = lightningBolt().id): CardInstanceState {
    return makeInstance(cardId, {
        id: `spare${i}`,
        zone: "hand",
        controllerId: "p1",
        ownerId: "p1",
    });
}

function castMove(state: GameState) {
    const move = enumerateMoves(state, "p1").find(
        (m) => m.kind === "cast-spell" && m.cardInstanceId === "spell"
    );
    expect(move).toBeDefined();
    return move!;
}

/** The two sandboxes, each returning the post-cast world. */
const SANDBOXES: Array<[string, (s: GameState) => GameState]> = [
    [
        "GREEDY (applyMoveForSearch)",
        (s) => applyMoveForSearch(s, "p1", castMove(s)),
    ],
    [
        "ISMCTS (applyMoveInSearch)",
        (s) => {
            const world = structuredClone(s);
            applyMoveInSearch(world, "p1", castMove(s));
            return world;
        },
    ],
];

const discarded = (s: GameState) =>
    getPlayer(s, "p1").graveyard.filter((c) => c.id.startsWith("spare"));

describe("mandatory discard additional cost — the search charges it (CR 601.2b / 601.2h)", () => {
    for (const [name, cast] of SANDBOXES) {
        describe(name, () => {
            it("Tormenting Voice discards exactly one other card", () => {
                const after = cast(
                    board("Tormenting Voice", [spare(0), spare(1)])
                );
                expect(discarded(after)).toHaveLength(1);
                expect(
                    getPlayer(after, "p1").graveyard.some(
                        (c) => c.id === "spell"
                    ) || after.stack.some((s) => s.id === "spell")
                ).toBe(true);
            });

            it("Cathartic Reunion discards exactly two other cards", () => {
                const after = cast(
                    board("Cathartic Reunion", [spare(0), spare(1), spare(2)])
                );
                expect(discarded(after)).toHaveLength(2);
            });

            it("Grab the Prize records the discarded card: nonland deals 2, land deals none", () => {
                const p2Life = (s: GameState) => {
                    // Resolve whatever the sandbox left on the stack.
                    while (s.stack.length > 0) resolveTopOfStack(s);
                    return getPlayer(s, "p2").life;
                };
                const nonland = cast(board("Grab the Prize", [spare(0)]));
                expect(discarded(nonland)).toHaveLength(1);
                expect(p2Life(nonland)).toBe(18);

                const land = cast(
                    board("Grab the Prize", [spare(0, MOUNTAIN)])
                );
                expect(discarded(land)).toHaveLength(1);
                expect(p2Life(land)).toBe(20);
            });
        });
    }
});
