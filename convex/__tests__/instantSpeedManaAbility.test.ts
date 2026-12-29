// "Activate only as an instant." on a mana ability (CR 602.5e, CR 117.1a): the
// player needs priority, so the ability is no answer to a cost being paid, even
// though a mana ability otherwise is (CR 605.3a). It stays a mana ability: with
// priority it is activated at once, the player's own spell on the stack
// included.
//
// Driven through the registered mutations on compiled definitions.

import { beforeAll, describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { getCardByName } from "../cards";
import { preloadDefinitions } from "../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";
import {
    tapForActivationPayment,
    tapForPayment,
    tapSourceIntoPayment,
    tapUntap,
} from "../game";
import { getLegalActions } from "../gre/rules";
import { specialActionPaymentPlan } from "../gre/specialActionPayment";
import type { CardInstanceState, GameState } from "../gre/state";
import {
    compiledDefinition,
    compiledLionsEyeDiamond,
} from "../oracle/__tests__/compiledDefinition.fixture";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const DIAMOND = compiledLionsEyeDiamond();
const PLAINS = getCardByName("Plains");
const ANGEL = getCardByName("Serra Angel");
const BEARS = getCardByName("Grizzly Bears");
const CYLIX = getCardByName("Mana Cylix");

/** A compiled artifact whose only text is `oracleText`. */
const compiledArtifact = (name: string, oracleText: string) =>
    compiledDefinition({
        name,
        manaCost: "{1}",
        typeLine: "Artifact",
        oracleText,
    });

/** The same restriction beside a plain {T}, a chooser and a fixed sacrifice:
 *  the three shapes the tap mutations resolve by different routes. */
const PLAIN = compiledArtifact(
    "Instant Rock",
    "{T}: Add {G}. Activate only as an instant."
);
const CHOOSER = compiledArtifact(
    "Instant Prism",
    "{T}: Add one mana of any color. Activate only as an instant."
);
const SACRIFICE = compiledArtifact(
    "Instant Petal",
    "Sacrifice this artifact: Add {C}{C}. Activate only as an instant."
);
/** A second, unrestricted ability on the same source. */
const MIXED = compiledArtifact(
    "Instant Lotus",
    "Sacrifice this artifact: Add {C}{C}. Activate only as an instant.\n{T}: Add {G}."
);

beforeAll(() => {
    preloadDefinitions([
        DIAMOND,
        PLAINS,
        ANGEL,
        BEARS,
        CYLIX,
        PLAIN,
        CHOOSER,
        SACRIFICE,
        MIXED,
    ]);
});

const own = (defId: string, id: string, zone = "battlefield") =>
    makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: zone as CardInstanceState["zone"],
    });

function board(sourceId: string): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    own(sourceId, "source"),
                    own(PLAINS.id, "plains-a"),
                    own(PLAINS.id, "plains-b"),
                ],
                hand: [own(ANGEL.id, "angel", "hand")],
            }),
            makePlayer("p2"),
        ],
    });
    state.phase = "PRECOMBAT_MAIN";
    state.activePlayerId = "p1";
    state.priorityPlayerId = "p1";
    return state;
}

type TapArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
    manaChoiceIndex?: number;
};
type PayArgs = Pick<TapArgs, "gameId" | "playerId"> & {
    payments: { cardInstanceId: string; manaChoiceIndex?: number }[];
};

function mutate<A>(handler: unknown, state: GameState, args: A) {
    const stub = makeMutationCtx("p1", [gameStateSeed(state)]);
    return {
        run: runMutation<A, void>(handler as Handler<A, void>, stub.ctx, args),
        state: () => stub.state(),
    };
}
const seat = { gameId: GAME_ID, playerId: "p1" };
const tap = (state: GameState, manaChoiceIndex?: number) =>
    mutate<TapArgs>(tapUntap, state, {
        ...seat,
        cardInstanceId: "source",
        ...(manaChoiceIndex !== undefined ? { manaChoiceIndex } : {}),
    });

/** Each source with the option a click names and the mana it adds. */
const SOURCES = [
    ["discard your hand and sacrifice", () => DIAMOND, 4, "G", 3],
    ["{T} with one output", () => PLAIN, undefined, "G", 1],
    ["{T} with a choice", () => CHOOSER, 4, "G", 1],
    ["sacrifice with one output", () => SACRIFICE, undefined, "C", 2],
] as const;

describe.each(SOURCES)(
    "activate only as an instant: %s (CR 602.5e)",
    (_cost, source, index, color, amount) => {
        it("adds its mana with priority, the player's own spell on the stack", async () => {
            const state = board(source().id);
            pushSpell(state, BEARS.id, "p1");
            const { run, state: after } = tap(state, index);
            await run;
            expect(after().players[0]!.manaPool[color]).toBe(amount);
            expect(after().stack).toHaveLength(1);
            expect(after().priorityPlayerId).toBe("p1");
        });

        it("is refused while a spell's cost is being paid", async () => {
            const state = board(source().id);
            state.pendingCast = {
                playerId: "p1",
                cardInstanceId: "angel",
                manaCost: { X: 3, W: 2 },
                tappedLandIds: [],
            };
            const { run, state: after } = mutate<PayArgs>(
                tapForPayment,
                state,
                {
                    ...seat,
                    payments: [
                        {
                            cardInstanceId: "source",
                            ...(index !== undefined
                                ? { manaChoiceIndex: index }
                                : {}),
                        },
                    ],
                }
            );
            await expect(run).rejects.toThrow();
            expect(after().players[0]!.hand).toHaveLength(1);
        });

        it("is refused while an ability's cost is being paid", async () => {
            const state = board(source().id);
            state.pendingActivation = {
                playerId: "p1",
                cardInstanceId: "plains-a",
                abilityId: "none",
                manaCost: { X: 1 },
                tappedLandIds: [],
                tapSource: false,
                sacrificeSource: false,
            } as GameState["pendingActivation"];
            await expect(
                mutate<TapArgs>(tapForActivationPayment, state, {
                    ...seat,
                    cardInstanceId: "source",
                    ...(index !== undefined ? { manaChoiceIndex: index } : {}),
                }).run
            ).rejects.toThrow("Activate only as an instant");
        });

        it("is refused while an effect asks its controller to pay", async () => {
            const state = board(source().id);
            const spell = pushSpell(state, BEARS.id, "p2");
            state.pendingChoices = [
                {
                    stackItemId: spell.id,
                    step: 0,
                    choiceId: "$paid",
                    playerId: "p1",
                    kind: "may-pay",
                    count: 1,
                    prompt: "Pay {1}?",
                    cost: { mana: { X: 1 } },
                },
            ];
            // The land beside it is the control: this window does take mana.
            await mutate<TapArgs>(tapUntap, structuredClone(state), {
                ...seat,
                cardInstanceId: "plains-a",
            }).run;
            await expect(tap(state, index).run).rejects.toThrow();
        });

        it("is refused by the payment tap itself, whatever the window (CR 508.1i)", () => {
            const state = board(source().id);
            const player = state.players[0]!;
            expect(() =>
                tapSourceIntoPayment(
                    state,
                    player,
                    player.battlefield[0]!,
                    index,
                    []
                )
            ).toThrow("Activate only as an instant");
            expect(player.battlefield).toHaveLength(3);
        });

        it("is in no auto-tap plan, which is made with priority and pays a cost", () => {
            const state = board(source().id);
            const player = state.players[0]!;
            player.battlefield = [player.battlefield[0]!];
            expect(
                specialActionPaymentPlan(state, player, { X: 1 })
            ).toBeNull();
        });
    }
);

/** The two a cast could count on: a sacrifice never is. */
describe.each([
    ["one output", () => PLAIN],
    ["a choice", () => CHOOSER],
] as const)("activate only as an instant: {T} with %s", (_label, source) => {
    it("is counted towards no cast", () => {
        // {3}{W}{W} with four Plains: one mana short without the source.
        const state = board(source().id);
        const player = state.players[0]!;
        player.battlefield.push(
            own(PLAINS.id, "plains-c"),
            own(PLAINS.id, "plains-d")
        );
        expect(getLegalActions(state, player, player.hand[0]!)).not.toContain(
            "cast"
        );
    });

    it("does not fund another mana ability's cost, which a land beside it pays", async () => {
        const state = board(source().id);
        state.players[0]!.battlefield.push(own(CYLIX.id, "cylix"));
        const { run, state: after } = mutate<TapArgs>(tapUntap, state, {
            ...seat,
            cardInstanceId: "cylix",
            manaChoiceIndex: 0,
        });
        await run;
        const permanents = after().players[0]!.battlefield;
        const tapped = permanents.filter((c) => c.isTapped).map((c) => c.id);
        expect(tapped).toHaveLength(2);
        expect(tapped).not.toContain("source");
    });
});

describe("a source with an unrestricted mana ability beside it", () => {
    it("pays with that one, and is not sacrificed", async () => {
        const state = board(MIXED.id);
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "angel",
            manaCost: { X: 3, W: 2 },
            tappedLandIds: [],
        };
        const { run, state: after } = mutate<PayArgs>(tapForPayment, state, {
            ...seat,
            payments: [{ cardInstanceId: "source" }],
        });
        await run;
        const player = after().players[0]!;
        expect(player.manaPool.G).toBe(1);
        expect(player.battlefield.map((c) => c.id)).toContain("source");
    });
});
