/**
 * A condition on how many modes (CR 700.2a / 700.2b / 601.4), driven with the
 * compiler's own reading of the printed cards: the cast through the real
 * `announceCast` → `selectTargets` → `selectSacrifice` mutations, the trigger
 * through the real announcement as it is put on the stack.
 */

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getCardByName, withTemporaryDefinitionAsync } from "../cards";
import { withTemporaryDefinition } from "../cards/registry";
import { announceCast, selectSacrifice, selectTargets } from "../game";
import { projectPublicState } from "../gameProjections";
import { raiseTriggerTargetSelection } from "../gre/rules";
import {
    resolveTopOfStack,
    type GameState,
    type StackItem,
} from "../gre/state";
import {
    compiledProbe,
    KIRK,
    PYRRHIC_STRIKE,
} from "../oracle/__tests__/modeCountUpgradeCards.fixture";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

type Args = Record<string, unknown>;
const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };
const HILL_GIANT = getCardByName("Hill Giant").id;
const SOL_RING = getCardByName("Sol Ring").id;

const permanent = (id: string, cardId: string, controllerId: string) =>
    makeInstance(cardId, {
        id,
        zone: "battlefield",
        controllerId,
        ownerId: controllerId,
    });

describe("choose both if the additional cost was paid (CR 601.4)", () => {
    const strike = compiledProbe(PYRRHIC_STRIKE, { manaCost: {} });
    const [ARTIFACT, CREATURE] = strike.modes!.map((m) => m.id) as [
        string,
        string,
    ];

    function harness() {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(strike.id, {
                            id: "strike",
                            zone: "hand",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                    battlefield: [
                        permanent("mine", HILL_GIANT, "p1"),
                        permanent("mine-2", HILL_GIANT, "p1"),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        permanent("ring", SOL_RING, "p2"),
                        permanent("giant", HILL_GIANT, "p2"),
                    ],
                }),
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        return makeMutationCtx("p1", [gameStateSeed(state)]);
    }
    type Harness = ReturnType<typeof harness>;
    const run = (h: Harness, mutation: unknown, args: Args) =>
        runMutation(mutation as Handler<Args, void>, h.ctx, {
            ...BASE,
            ...args,
        });
    const announce = (h: Harness, chosenModeIds: string[], paid: boolean) =>
        run(h, announceCast, {
            cardInstanceId: "strike",
            chosenModeIds,
            ...(paid ? { kickerPayments: { blight: 1 } } : {}),
        });
    const target = (h: Harness, targetId: string) =>
        run(h, selectTargets, {
            targets: [{ targetType: "permanent", targetId }],
        });

    it("unpaid announces one mode, paid owes both", async () => {
        await withTemporaryDefinitionAsync(strike, async () => {
            await expect(
                announce(harness(), [ARTIFACT, CREATURE], false)
            ).rejects.toThrow(/at most 1 mode/);
            await expect(announce(harness(), [ARTIFACT], true)).rejects.toThrow(
                /at least 2 mode/
            );
        });
    });

    it("paid, both modes resolve on their own targets and the blight is owed", async () => {
        await withTemporaryDefinitionAsync(strike, async () => {
            const h = harness();
            await announce(h, [ARTIFACT, CREATURE], true);
            await target(h, "ring");
            await target(h, "giant");
            await run(h, selectSacrifice, { cardInstanceId: "mine" });
            const state = h.state();
            expect(state.stack[0]?.chosenModeIds).toEqual([ARTIFACT, CREATURE]);
            expect(
                state.players[0].battlefield.find((c) => c.id === "mine")
                    ?.counters?.["-1/-1"]
            ).toBe(2);
            resolveTopOfStack(state);
            expect(state.players[1].battlefield).toHaveLength(0);
        });
    });
});

describe("choose one or more with an empty hand (CR 700.2b)", () => {
    const kirk = compiledProbe(KIRK);

    function announced(handSize: number): GameState {
        const filler = (id: string, zone: "hand" | "library") =>
            makeInstance(HILL_GIANT, {
                id,
                zone,
                controllerId: "p1",
                ownerId: "p1",
            });
        const source = permanent("kirk", kirk.id, "p1");
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [source],
                    hand: Array.from({ length: handSize }, (_, i) =>
                        filler(`h-${i}`, "hand")
                    ),
                    library: [filler("lib", "library")],
                }),
                // The opponent's empty hand is not "you".
                makePlayer("p2"),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
        });
        const trigger: StackItem = {
            ...structuredClone(source),
            id: "trigger",
            zone: "stack",
            triggeredAbilityId: kirk.triggerDescriptors![0]!.id,
            triggerSourceId: "kirk",
        } as StackItem;
        state.stack.push(trigger);
        raiseTriggerTargetSelection(state);
        return state;
    }

    it("reads the announcer's hand as the ability is put on the stack", () =>
        withTemporaryDefinition(kirk, () => {
            const count = (state: GameState) =>
                projectPublicState(state, 1, "p1").pendingChoices?.[0]?.count;
            expect(count(announced(1))).toBe(1);
            expect(count(announced(0))).toEqual({ min: 1, max: 3 });
        }));
});
