// Split attack declarations — CR 508.1b: the active player announces, for
// EACH attacking creature, which player or planeswalker it attacks. The
// enumeration must offer declarations that send part of the attack at a
// defending planeswalker and the rest at the player, within the same bound
// the whole-attack-at-one-target variants already had.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardInstanceState, GameState } from "../state";
import { enumerateMoves, MAX_COMBINATIONS, type Move } from "../moves";

type DeclareAttackers = Extract<Move, { kind: "declare-attackers" }>;

const HILL_GIANT = getCardByName("Hill Giant").id; // 3/3
const CRAW_WURM = getCardByName("Craw Wurm").id; // 6/4
const BEARS = getCardByName("Grizzly Bears").id; // 2/2
const SAHEELI = getCardByName("Saheeli, Sublime Artificer").id;
const LILIANA = getCardByName("Liliana of the Veil").id;

function attacker(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
    });
}

function walker(cardId: string, id: string, loyalty: number) {
    return makeInstance(cardId, {
        id,
        controllerId: "p2",
        ownerId: "p2",
        counters: { loyalty },
    });
}

function board(
    mine: CardInstanceState[],
    theirs: CardInstanceState[]
): GameState {
    return makeState({
        turn: 5,
        phase: "DECLARE_ATTACKERS",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", { battlefield: mine }),
            makePlayer("p2", { battlefield: theirs, life: 12 }),
        ],
        combat: {
            attackerIds: [],
            confirmed: false,
            blockerAssignments: {},
            blockersConfirmed: false,
        },
    });
}

function declarations(state: GameState): DeclareAttackers[] {
    return enumerateMoves(state, "p1").filter(
        (m): m is DeclareAttackers => m.kind === "declare-attackers"
    );
}

/** A declaration that aims some attackers at `walkerId` and sends at least
 *  one other attacker at the defending player. */
function isSplitAt(move: DeclareAttackers, walkerId: string): boolean {
    const targets = move.attackTargets ?? {};
    const atWalker = move.attackerIds.filter((id) => targets[id] === walkerId);
    const atPlayer = move.attackerIds.filter((id) => targets[id] === undefined);
    return atWalker.length > 0 && atPlayer.length > 0;
}

describe("split attack declarations (CR 508.1b)", () => {
    it("offers Hill Giant at the planeswalker with Craw Wurm at the player", () => {
        const state = board(
            [attacker(HILL_GIANT, "giant"), attacker(CRAW_WURM, "wurm")],
            [walker(SAHEELI, "saheeli", 3)]
        );
        const split = declarations(state).find(
            (m) =>
                m.attackerIds.length === 2 &&
                m.attackerIds.includes("giant") &&
                m.attackerIds.includes("wurm") &&
                m.attackTargets?.giant === "saheeli" &&
                m.attackTargets?.wurm === undefined
        );
        expect(split).toBeDefined();
    });

    it("offers a split at each of two defending planeswalkers", () => {
        const state = board(
            [
                attacker(HILL_GIANT, "giant"),
                attacker(CRAW_WURM, "wurm"),
                attacker(BEARS, "bears"),
            ],
            [walker(SAHEELI, "saheeli", 3), walker(LILIANA, "liliana", 2)]
        );
        const moves = declarations(state);
        expect(moves.some((m) => isSplitAt(m, "saheeli"))).toBe(true);
        expect(moves.some((m) => isSplitAt(m, "liliana"))).toBe(true);
    });

    it("on a wide board stays within the ceiling and keeps the plain declarations", () => {
        const mine = [
            attacker(HILL_GIANT, "a1"),
            attacker(CRAW_WURM, "a2"),
            attacker(BEARS, "a3"),
            attacker(HILL_GIANT, "a4"),
            attacker(BEARS, "a5"),
            attacker(CRAW_WURM, "a6"),
            attacker(BEARS, "a7"),
        ];
        const withWalkers = board(mine, [
            walker(SAHEELI, "saheeli", 3),
            walker(LILIANA, "liliana", 4),
        ]);
        const without = board(
            mine.map((c) => ({ ...c })),
            []
        );
        const plainBefore = declarations(without);
        const moves = declarations(withWalkers);
        const plain = moves.filter((m) => m.attackTargets === undefined);
        expect(plain).toEqual(plainBefore);
        const aimed = moves.filter((m) => m.attackTargets !== undefined);
        expect(aimed.length).toBeLessThanOrEqual(MAX_COMBINATIONS);
        expect(moves.length).toBeLessThanOrEqual(
            plainBefore.length + MAX_COMBINATIONS
        );
        // A cut never drops every split of one planeswalker.
        expect(aimed.some((m) => isSplitAt(m, "saheeli"))).toBe(true);
        expect(aimed.some((m) => isSplitAt(m, "liliana"))).toBe(true);
    });

    it("never aims a player-pinned attacker at a planeswalker, in a split either (CR 508.1d)", () => {
        const giant = attacker(HILL_GIANT, "giant");
        giant.grantedAttackRequirements = [{ seq: 1, defenderId: "p2" }];
        const state = board(
            [giant, attacker(CRAW_WURM, "wurm")],
            [walker(SAHEELI, "saheeli", 3)]
        );
        const moves = declarations(state);
        expect(moves.every((m) => m.attackTargets?.giant === undefined)).toBe(
            true
        );
        // The free attacker still splits off at the walker.
        expect(
            moves.some(
                (m) =>
                    m.attackerIds.includes("giant") &&
                    m.attackTargets?.wurm === "saheeli"
            )
        ).toBe(true);
    });
});
