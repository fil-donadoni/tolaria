// CR 118.12 + CR 118.3 + CR 701.21a — "you may sacrifice three OTHER nonland
// permanents. If you do, return a creature card from your graveyard to the
// battlefield with a finality counter on it" (Scavenger's Talent). The
// sacrifice is a `mayPay` permanent leg: payable only while three matching
// permanents OTHER than the source remain, so the resolving ability's source
// is taken out of the pool as the Op runs. The Effect Script is the one the
// compiler produces for the card (its golden fixture), driven through the real
// trigger scan, resolution and may-pay submit.

import { describe, expect, it } from "vitest";
import { getDefinition, withTemporaryDefinition } from "../../cards";
import { expandCompiledTriggers } from "../../cards/compiledTriggers";
import type { CardDefinition, EffectOp, GameEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { GOLDEN_FIXTURES } from "../../oracle/grammar/fixtures";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
import {
    canPayMayPayCost,
    getMayPaySacrificeCandidateIds,
    getPlayer,
    resolveTopOfStack,
    type GameState,
} from "../state";
import { collectTriggers } from "../triggers";

/** Grizzly Bears — a plain green 2/2. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const SOURCE_DEF = "test-14052-other-permanents-source";
const ABILITY_ID = "test-14052-other-permanents";

/** The compiled level-3 Effect Script of Scavenger's Talent. */
function compiledEffects(): EffectOp[] {
    const fixture = GOLDEN_FIXTURES.find(
        (row) => row.card.name === "Scavenger's Talent"
    )!;
    const bar = fixture.expected.classLevelBars!.find((b) => b.level === 3)!;
    return [...bar.triggerDescriptors![0]!.effects!];
}

/** An enchantment whose "another creature you control enters" trigger runs
 *  the compiled script — the head only starts the resolution. */
function sourceDefinition(): CardDefinition {
    return expandCompiledTriggers({
        id: SOURCE_DEF,
        name: "Other Permanents Source",
        rarity: "common",
        types: ["Enchantment"],
        manaCost: {},
        triggerDescriptors: [
            {
                id: ABILITY_ID,
                oracleText: "test head",
                head: { kind: "entered", scope: "another-yours" },
                effects: compiledEffects(),
            },
        ],
    });
}

const entered: GameEvent = {
    type: "PERMANENT_ENTERED",
    instanceId: "b1",
    controllerId: "p1",
    types: ["Creature"],
};

/** p1 controls the source and `others` Bears; a Bears card in the graveyard. */
function resolvedBoard(others: number): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(SOURCE_DEF, {
                        id: "src",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    ...Array.from({ length: others }, (_, i) =>
                        makeInstance(BEARS, {
                            id: `b${i + 1}`,
                            controllerId: "p1",
                            ownerId: "p1",
                        })
                    ),
                ],
                graveyard: [
                    makeInstance(BEARS, {
                        id: "dead",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "graveyard",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    const items = collectTriggers(state, [entered]).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    );
    expect(items).toHaveLength(1);
    state.stack.push(items[0]!);
    resolveTopOfStack(state);
    return state;
}

function withSource<T>(body: () => T): T {
    expect(getDefinition(BEARS).name).toBe("Grizzly Bears");
    return withTemporaryDefinition(sourceDefinition(), body);
}

describe("a may-pay sacrifice of OTHER permanents leaves the source out (CR 118.3 + CR 701.21a)", () => {
    it("three others pay it: the source is never a candidate", () =>
        withSource(() => {
            const state = resolvedBoard(3);
            const head = state.pendingChoices?.[0];
            expect(head?.kind).toBe("may-pay");
            expect(canPayMayPayCost(state, "p1", head!.cost!)).toBe(true);
            expect(
                getMayPaySacrificeCandidateIds(state, "p1", head!.cost!).sort()
            ).toEqual(["b1", "b2", "b3"]);
        }));

    it("two others and the source cannot pay it: nothing is offered, nothing returns (CR 118.3)", () =>
        withSource(() => {
            const state = resolvedBoard(2);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            const p1 = getPlayer(state, "p1");
            expect(p1.battlefield.map((c) => c.id).sort()).toEqual([
                "b1",
                "b2",
                "src",
            ]);
            expect(p1.graveyard.map((c) => c.id)).toEqual(["dead"]);
        }));

    it("paid: the three are sacrificed and the picked card returns with a finality counter (CR 122.6)", () =>
        withSource(() => {
            const state = resolvedBoard(3);
            applyMayPaySubmit(state, {
                playerId: "p1",
                accept: true,
                sacrificeIds: ["b1", "b2", "b3"],
            });
            const pick = state.pendingChoices?.[0];
            if (pick !== undefined)
                applyPendingChoiceSubmit(state, {
                    playerId: pick.playerId,
                    stackItemId: pick.stackItemId,
                    step: pick.step,
                    choiceId: pick.choiceId,
                    cardInstanceIds: ["dead"],
                });
            const p1 = getPlayer(state, "p1");
            expect(p1.battlefield.map((c) => c.id).sort()).toEqual([
                "dead",
                "src",
            ]);
            const returned = p1.battlefield.find((c) => c.id === "dead")!;
            expect(returned.counters?.finality).toBe(1);
        }));
});
