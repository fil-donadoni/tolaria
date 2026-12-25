/**
 * Spree (CR 702.172a) — "Choose one or more modes. As an additional cost to
 * cast this spell, pay the costs associated with those modes." Driven with the
 * real Three Steps Ahead: the castability gate, the `announceCast` and
 * `selectTargets` handlers, the commit, the resolution, the wire projection and
 * a cast made during another spell's resolution.
 */

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../cards";
import type { EffectOp } from "../cards/types";
import { announceCast, selectTargets } from "../game";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";
import type { Id } from "../_generated/dataModel";
import { getLegalActions } from "../gre/rules";
import { applyPendingChoiceSubmit } from "../gre/pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack, type GameState } from "../gre/state";
import { projectPublicState } from "../gameProjections";

const SPELL = "steps";
const BASE = { gameId: "game-1" as Id<"games">, playerId: "p1" };
const spree = () => getCardByName("Three Steps Ahead");
/** Counter / copy / draw, in printed order. */
const mode = (n: 1 | 2 | 3) => spree().modes![n - 1].id;

type Pool = Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>;

/** p1 holds Three Steps Ahead with `islands` untapped Islands and `pool`
 *  floating; with `bear` it also controls a Grizzly Bears. */
function board(opts: {
    islands?: number;
    pool?: Pool;
    bear?: boolean;
    zone?: "hand" | "library";
}): GameState {
    const mine = (
        name: string,
        id: string,
        zone: "hand" | "library" | "battlefield"
    ) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone,
        });
    const zone = opts.zone ?? "hand";
    const steps = mine("Three Steps Ahead", SPELL, zone);
    const library = Array.from({ length: 4 }, (_, i) =>
        mine("Plains", `lib${i}`, "library")
    );
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: zone === "hand" ? [steps] : [],
                library: zone === "library" ? [steps, ...library] : library,
                battlefield: [
                    ...Array.from({ length: opts.islands ?? 0 }, (_, i) =>
                        mine("Island", `island${i}`, "battlefield")
                    ),
                    ...(opts.bear
                        ? [mine("Grizzly Bears", "bears", "battlefield")]
                        : []),
                ],
            }),
            makePlayer("p2"),
        ],
        phase: "PRECOMBAT_MAIN",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    Object.assign(getPlayer(state, "p1").manaPool, opts.pool ?? {});
    return state;
}

async function announce(
    harness: ReturnType<typeof makeMutationCtx>,
    args: Record<string, unknown>
): Promise<void> {
    await runMutation(
        announceCast as unknown as Handler<Record<string, unknown>, void>,
        harness.ctx,
        { ...BASE, cardInstanceId: SPELL, ...args }
    );
}

const canCast = (state: GameState): boolean => {
    const p1 = getPlayer(state, "p1");
    return getLegalActions(state, p1, p1.hand[0]).includes("cast");
};

const floating = (state: GameState): number =>
    Object.values(getPlayer(state, "p1").manaPool).reduce((a, b) => a + b, 0);

describe("Spree — castability (CR 702.172a / 700.2a)", () => {
    // {U} + {2} for the draw mode is the cheapest mode with no target.
    it.each([
        [1, false],
        [2, false],
        [3, true],
    ])("%i Island(s), nothing to target: castable %s", (islands, castable) => {
        expect(canCast(board({ islands }))).toBe(castable);
    });

    // Phantom Interference: {U} + {3} makes a token, {U} + {1} counters target
    // spell. Two or three mana pay only for the counter mode, which can't be
    // chosen with no spell to target.
    it.each([
        [3, false, false],
        [3, true, true],
        [4, false, true],
    ])(
        "%i Islands, a spell to counter %s: castable %s",
        (islands, spellOnStack, castable) => {
            const state = board({ islands });
            const p1 = getPlayer(state, "p1");
            p1.hand = [
                makeInstance(getCardByName("Phantom Interference").id, {
                    id: "phantom",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "hand",
                }),
            ];
            if (spellOnStack)
                pushSpell(state, getCardByName("Grizzly Bears").id, "p2");
            expect(canCast(state)).toBe(castable);
        }
    );
});

describe("Spree — announcement through the real cast path", () => {
    it("ONE mode owes the printed cost plus that mode's cost", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { U: 1, C: 4 } })),
        ]);
        await announce(harness, { chosenModeIds: [mode(3)] });
        const state = harness.state();
        expect(state.stack).toHaveLength(1);
        expect(floating(state)).toBe(2);
        // CR 702.33d — never "kicked".
        expect(state.stack[0].unkickedCostPayments).toEqual({ "spree-3": 1 });
        expect(state.stack[0].kickerPayments).toBeUndefined();
        expect(
            projectPublicState(state, 1, "p1").stack[0].chosenModeIds
        ).toEqual([mode(3)]);
    });

    it("TWO modes owe both costs, and both resolve in printed order", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { U: 1, C: 5 }, bear: true })),
        ]);
        await announce(harness, { chosenModeIds: [mode(3), mode(2)] });
        await runMutation(
            selectTargets as unknown as Handler<Record<string, unknown>, void>,
            harness.ctx,
            {
                ...BASE,
                targets: [{ targetType: "permanent", targetId: "bears" }],
            }
        );
        const state = harness.state();
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack[0].chosenModeIds).toEqual([mode(2), mode(3)]);
        expect(floating(state)).toBe(0);
        expect(state.stack[0].unkickedCostPayments).toEqual({
            "spree-2": 1,
            "spree-3": 1,
        });
        resolveTopOfStack(state);
        const p1 = getPlayer(state, "p1");
        expect(p1.battlefield).toHaveLength(2);
        const discard = state.pendingChoices![0];
        expect(p1.hand.map((c) => c.id)).toEqual(["lib0", "lib1"]);
        applyPendingChoiceSubmit(state, {
            playerId: discard.playerId,
            stackItemId: discard.stackItemId,
            step: discard.step,
            choiceId: discard.choiceId,
            cardInstanceIds: ["lib0"],
        });
        expect(getPlayer(state, "p1").hand.map((c) => c.id)).toEqual(["lib1"]);
    });

    it("mana that covers one mode does not cover two: the cast stays unpaid", async () => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { U: 1, C: 4 }, bear: true })),
        ]);
        await announce(harness, { chosenModeIds: [mode(2), mode(3)] });
        await runMutation(
            selectTargets as unknown as Handler<Record<string, unknown>, void>,
            harness.ctx,
            {
                ...BASE,
                targets: [{ targetType: "permanent", targetId: "bears" }],
            }
        );
        const state = harness.state();
        expect(state.stack).toHaveLength(0);
        expect(state.pendingCast?.manaCost).toMatchObject({ U: 1, X: 5 });
    });

    it.each([
        ["no mode", { chosenModeIds: [] }, /must choose a mode/],
        [
            "the same mode twice (CR 700.2d)",
            { chosenModeIds: [0, 0] },
            /can't be chosen more than once/,
        ],
        [
            "a cost for a mode not chosen",
            { chosenModeIds: [0], kickerPayments: { "spree-2": 1 } },
            /exactly when that mode is chosen/,
        ],
    ])("refuses %s", async (_name, args, error) => {
        const harness = makeMutationCtx("p1", [
            gameStateSeed(board({ pool: { U: 5, C: 5 }, bear: true })),
        ]);
        await expect(
            announce(harness, {
                ...args,
                chosenModeIds: args.chosenModeIds.map(() => mode(3)),
            })
        ).rejects.toThrow(error);
    });
});

describe("Spree — a cast during resolution (CR 608.2g / 118.9d)", () => {
    const FREE_TOP_CAST = "test-spree-free-top-cast";
    registerTokenDefinition({
        id: FREE_TOP_CAST,
        name: FREE_TOP_CAST,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects: [
            {
                op: "castDuringResolution",
                fromTopOfLibrary: true,
                player: "controller",
                free: true,
            },
        ] as EffectOp[],
    });

    function submit(state: GameState, id: string): void {
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [id],
        });
    }

    function offer(islands: number): GameState {
        const state = board({ islands, zone: "library" });
        pushSpell(state, FREE_TOP_CAST, "p1");
        resolveTopOfStack(state);
        return state;
    }

    const optionIds = (state: GameState) =>
        state.pendingChoices?.[0]?.options?.map((o) => o.id);

    it("a waived mana cost still owes the chosen mode's cost", () => {
        const state = offer(2);
        submit(state, "cast");
        // {2} is payable, {3} is not.
        expect(optionIds(state)).toEqual([mode(1), mode(3)]);
        submit(state, mode(3));
        const cast = state.stack.find((s) => s.id === SPELL);
        expect(cast?.unkickedCostPayments).toEqual({ "spree-3": 1 });
        const lands = getPlayer(state, "p1").battlefield;
        expect(lands.filter((c) => c.isTapped)).toHaveLength(2);
    });

    it("with no mode payable the cast is not offered", () => {
        const state = offer(1);
        expect(optionIds(state)).not.toContain("cast");
        expect(state.stack.some((s) => s.id === SPELL)).toBe(false);
    });
});
