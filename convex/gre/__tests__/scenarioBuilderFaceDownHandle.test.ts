// specFromState → buildStateFromScenario — a face-down permanent referenced
// by its Scenario Spec handle (CR 708.2 / 708.6).
//
// A face-down permanent has no name (CR 708.2a), so a reference by presented
// name cannot point at it: an Equipment on it, or its attacker or blocker
// role, used to be dropped. CR 708.6 already requires face-down permanents to
// be told apart; the spec's handle is that differentiation, and reveals no
// more than the board shows.

import { describe, expect, it } from "vitest";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { makeState } from "../../cards/__tests__/setup.helper";
import { getCardByName, tryGetCardByName } from "../../cards";
import { findTokenSpec } from "../../cards/tokenCatalogue";
import {
    collectUnresolvedCardNames,
    type ScenarioSpec,
} from "../../debugScenarioSpec";
import type { CardInstanceState, GameState } from "../state";

const SHIVAN = getCardByName("Shivan Dragon").id;
const BEARS = getCardByName("Grizzly Bears").id;
const GIANT = getCardByName("Hill Giant").id;
const BONESPLITTER = getCardByName("Bonesplitter").id;

const defId = (card: CardInstanceState) =>
    (card.card as { id?: string }).id ?? "";

/** The face-down permanent whose real identity is `realId`. */
function faceDownOf(
    state: GameState,
    seat: 0 | 1,
    realId: string
): CardInstanceState {
    const found = state.players[seat].battlefield.find(
        (c) => c.faceDown && c.faceDownOf === realId
    );
    expect(found, `a face-down ${realId} on seat ${seat}`).toBeDefined();
    return found!;
}

function equipment(state: GameState, seat: 0 | 1): CardInstanceState {
    return state.players[seat].battlefield.find(
        (c) => defId(c) === BONESPLITTER
    )!;
}

describe("specFromState — an Equipment on a face-down creature (CR 301.5 / 708.2 / 708.6)", () => {
    it("lowers the attachment through the host's handle and rebuilds it on the SAME face-down creature", () => {
        // Two face-down creatures, so a reference that merely says "a
        // face-down creature" would bind the first and lose the link.
        const raw = buildStateFromScenario(makeState(), {
            cards: [
                { name: "Shivan Dragon", owner: "me", faceDown: true },
                { name: "Grizzly Bears", owner: "me", faceDown: true },
                { name: "Bonesplitter", owner: "me" },
            ],
        });
        equipment(raw, 0).attachedTo = faceDownOf(raw, 0, BEARS).id;

        const { spec, dropped } = specFromState(raw, { mySeatId: "p1" });

        expect(dropped.filter((n) => n.startsWith("face-down host:"))).toEqual(
            []
        );
        const host = spec.cards.find((c) => c.name === "Grizzly Bears")!;
        expect(host.faceDown).toBe(true);
        expect(host.handle).toBeDefined();
        const bonesplitter = spec.cards.find((c) => c.name === "Bonesplitter")!;
        expect(bonesplitter.attachedTo).toBe(host.handle);
        // The handle names no card: it says nothing the board does not show.
        expect(tryGetCardByName(host.handle!)).toBeFalsy();

        const rebuilt = buildStateFromScenario(makeState(), spec);
        const bears = faceDownOf(rebuilt, 0, BEARS);
        expect(bears.card.id).not.toBe(BEARS);
        expect(equipment(rebuilt, 0).attachedTo).toBe(bears.id);
        expect(
            collectUnresolvedCardNames(
                spec,
                (name) => Boolean(tryGetCardByName(name)),
                (name) => Boolean(findTokenSpec(name))
            )
        ).toEqual([]);
    });
});

describe("specFromState — a face-down creature in combat (CR 508.1 / 509.1 / 708.6)", () => {
    /** Me attacking with the SECOND of two face-down creatures, the
     *  opponent's face-down creature blocking it — no face-up name anywhere
     *  in the combat. */
    function combatBoard(): GameState {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: "Shivan Dragon", owner: "me", faceDown: true },
                { name: "Grizzly Bears", owner: "me", faceDown: true },
                { name: "Hill Giant", owner: "opp", faceDown: true },
            ],
            phase: "DECLARE_BLOCKERS",
            turn: 5,
        });
        const attacker = faceDownOf(state, 0, BEARS);
        const blocker = faceDownOf(state, 1, GIANT);
        attacker.isAttacking = true;
        attacker.hasAttackedThisTurn = true;
        attacker.isTapped = true;
        blocker.isBlocking = true;
        blocker.hasBlockedThisTurn = true;
        state.creatureAttackedThisTurn = true;
        state.combat = {
            attackerIds: [attacker.id],
            confirmed: true,
            blockerAssignments: { [blocker.id]: [attacker.id] },
            blockersConfirmed: true,
            blockedAttackerIds: [attacker.id],
        };
        return state;
    }

    it("lowers the attacker and the blocker by handle, with no combat note", () => {
        const { spec, dropped } = specFromState(combatBoard(), {
            mySeatId: "p1",
        });

        expect(dropped.filter((n) => n.startsWith("combat:"))).toEqual([]);
        const handleOf = (name: string) =>
            spec.cards.find((c) => c.name === name)!.handle;
        expect(spec.combat?.attackers).toEqual([handleOf("Grizzly Bears")]);
        expect(spec.combat?.blockers).toEqual([
            { blocker: handleOf("Hill Giant"), blocking: [0] },
        ]);
        expect(spec.combat?.attackedThisTurn?.me).toEqual([
            handleOf("Grizzly Bears"),
        ]);
        expect(spec.combat?.blockedThisTurn?.opp).toEqual([
            handleOf("Hill Giant"),
        ]);
    });

    it("rebuilds the SAME face-down creatures in their roles", () => {
        const { spec } = specFromState(combatBoard(), { mySeatId: "p1" });

        const rebuilt = buildStateFromScenario(makeState(), spec);

        const attacker = faceDownOf(rebuilt, 0, BEARS);
        const idle = faceDownOf(rebuilt, 0, SHIVAN);
        const blocker = faceDownOf(rebuilt, 1, GIANT);
        expect(rebuilt.combat?.attackerIds).toEqual([attacker.id]);
        expect(attacker.isAttacking).toBe(true);
        expect(attacker.hasAttackedThisTurn).toBe(true);
        expect(idle.isAttacking).toBeFalsy();
        expect(rebuilt.combat?.blockerAssignments).toEqual({
            [blocker.id]: [attacker.id],
        });
        expect(blocker.hasBlockedThisTurn).toBe(true);
    });
});

describe("buildStateFromScenario — a hand-written handle (CR 708.6)", () => {
    const base: ScenarioSpec = {
        cards: [
            {
                name: "Grizzly Bears",
                owner: "me",
                faceDown: true,
                handle: "face-down #1",
            },
            { name: "Bonesplitter", owner: "me", attachedTo: "face-down #1" },
        ],
    };

    it("attaches to the entry carrying the handle", () => {
        const state = buildStateFromScenario(makeState(), base);
        expect(equipment(state, 0).attachedTo).toBe(
            faceDownOf(state, 0, BEARS).id
        );
    });

    it("refuses a handle on an entry that is not a single face-down permanent", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [{ name: "Grizzly Bears", owner: "me", handle: "x" }],
            })
        ).toThrow(/handle/);
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    {
                        name: "Grizzly Bears",
                        owner: "me",
                        faceDown: true,
                        count: 2,
                        handle: "x",
                    },
                ],
            })
        ).toThrow(/handle/);
    });

    it("refuses a handle that is a card or token name, which it would shadow", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    {
                        name: "Grizzly Bears",
                        owner: "me",
                        faceDown: true,
                        handle: "Hill Giant",
                    },
                    { name: "Hill Giant", owner: "me" },
                    {
                        name: "Bonesplitter",
                        owner: "me",
                        attachedTo: "Hill Giant",
                    },
                ],
            })
        ).toThrow(/handle/);
    });

    it("refuses two entries sharing one handle", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    {
                        name: "Grizzly Bears",
                        owner: "me",
                        faceDown: true,
                        handle: "x",
                    },
                    {
                        name: "Hill Giant",
                        owner: "me",
                        faceDown: true,
                        handle: "x",
                    },
                ],
            })
        ).toThrow(/handle/);
    });
});
