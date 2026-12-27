// Blight as an optional additional cost — CR 701.68 / 118.8b (issue #14307).
//
// CR 701.68a: "To 'blight N' means to put N -1/-1 counters on a creature you
// control." CR 701.68b: a player unable to do so "can't choose to blight".
// The definition is the compiler's own reading of Requiting Hex, cast through
// the real commit path (`finalizeTargetSelection`, `selectSacrificeOnState`).
import { describe, it, expect } from "vitest";
import { finalizeTargetSelection, selectSacrificeOnState } from "../../game";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type PendingTarget,
} from "../state";
import { canPayKickerLegs } from "../kicker";
import { applySacrificeSelection } from "../sacrificeChoice";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";

const SPELL_ID = "spell";
const HILL_GIANT = getCardByName("Hill Giant").id;
const GRIZZLY_BEARS = getCardByName("Grizzly Bears").id;

function requitingHex(): CardDefinition {
    const out = compileCard(
        oracleCard({
            name: "Requiting Hex",
            manaCost: "{B}",
            typeLine: "Instant",
            oracleText:
                "As an additional cost to cast this spell, you may blight 1. (You may put a -1/-1 counter on a creature you control.)\nDestroy target creature with mana value 2 or less. If this spell's additional cost was paid, you gain 2 life.",
        })
    );
    if (out.state === "unparsed") throw new Error("Requiting Hex unparsed");
    return { ...out.definition, id: "requiting-hex-probe" } as CardDefinition;
}

function permanent(id: string, cardId: string, controllerId: string) {
    return makeInstance(cardId, {
        id,
        zone: "battlefield",
        controllerId,
        ownerId: controllerId,
    });
}

function board(def: CardDefinition, mine: CardInstanceState[]): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(def.id, {
                        id: SPELL_ID,
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: mine,
                manaPool: { W: 0, U: 0, B: 1, R: 0, G: 0, C: 0 },
            }),
            makePlayer("p2", {
                battlefield: [permanent("bears", GRIZZLY_BEARS, "p2")],
            }),
        ],
    });
}

function cast(state: GameState, paid: boolean) {
    const pt: PendingTarget = {
        playerId: "p1",
        cardInstanceId: SPELL_ID,
        targetType: "Creature",
        count: 1,
        selected: [{ type: "permanent", id: "bears" }],
        ...(paid ? { kickerPayments: { "optional-cost": 1 } } : {}),
    };
    finalizeTargetSelection(state, pt, "p1");
}

const minusCounters = (state: GameState, id: string) =>
    state.players[0].battlefield.find((c) => c.id === id)?.counters?.[
        "-1/-1"
    ] ?? 0;

describe("Blight N as an optional additional cost (CR 701.68a / 118.8b)", () => {
    const def = requitingHex();

    it("puts N -1/-1 counters on the creature the caster picks, and the paid gate opens", () =>
        withTemporaryDefinition(def, () => {
            const state = board(def, [
                permanent("giant", HILL_GIANT, "p1"),
                permanent("other", HILL_GIANT, "p1"),
            ]);
            cast(state, true);
            const req = state.pendingCast?.sacrificeSelection?.requirements[0];
            expect(req).toMatchObject({ action: "blight", counters: 1 });
            selectSacrificeOnState(state, {
                playerId: "p1",
                cardInstanceId: "giant",
            });
            expect(state.pendingCast).toBeFalsy();
            expect(minusCounters(state, "giant")).toBe(1);
            expect(minusCounters(state, "other")).toBe(0);
            expect(state.players[0].battlefield).toHaveLength(2);
            resolveTopOfStack(state);
            expect(state.players[0].life).toBe(22);
            expect(state.players[1].battlefield).toHaveLength(0);
        }));

    it("an unpaid cost puts no counter and leaves the gate shut", () =>
        withTemporaryDefinition(def, () => {
            const state = board(def, [permanent("giant", HILL_GIANT, "p1")]);
            cast(state, false);
            expect(state.pendingCast).toBeFalsy();
            expect(minusCounters(state, "giant")).toBe(0);
            resolveTopOfStack(state);
            expect(state.players[0].life).toBe(20);
            expect(state.players[1].battlefield).toHaveLength(0);
        }));

    it("a caster who controls no creature can't choose to blight (CR 701.68b)", () =>
        withTemporaryDefinition(def, () => {
            const payable = (mine: CardInstanceState[]) => {
                const state = board(def, mine);
                return canPayKickerLegs(
                    state,
                    state.players[0],
                    def,
                    { "optional-cost": 1 },
                    SPELL_ID,
                    state.players[0].hand[0]
                );
            };
            expect(payable([])).toBe(false);
            expect(payable([permanent("giant", HILL_GIANT, "p1")])).toBe(true);
        }));

    it("blight 2 puts two counters through the counter mutator (COUNTER_ADDED)", () =>
        withTemporaryDefinition(def, () => {
            const state = board(def, [permanent("giant", HILL_GIANT, "p1")]);
            state.pendingEvents = [];
            applySacrificeSelection(state, {
                playerId: "p1",
                reason: "Blight 2",
                requirements: [
                    {
                        filter: { types: ["Creature"] },
                        count: 1,
                        action: "blight",
                        counters: 2,
                    },
                ],
                picked: ["giant"],
            });
            expect(minusCounters(state, "giant")).toBe(2);
            expect(state.pendingEvents).toContainEqual(
                expect.objectContaining({
                    type: "COUNTER_ADDED",
                    instanceId: "giant",
                    counterType: "-1/-1",
                    added: 2,
                })
            );
        }));
});
