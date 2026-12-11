// CR 616.1 / 605.3b (ADR 0190 Amendment IX) — a mana ability's own cost paid
// at a tap is a unit of work for the replacement-order choice. A source
// sacrificed for mana meets its graveyard-bound replacements like any other
// sacrificed permanent: its controller chooses which applies first. The tap
// parks on the non-stack activation, whose commit suspends before anything is
// paid, and the answer re-runs it. A pair that ends the event alike asks
// nobody, and the tap pays inline as before.
//
// Through the real mutations: the priority tap (`tapUntap`) and the payment
// tap (`tapForPayment`), answered by `submitReplacementOrder`.

import { beforeAll, describe, expect, it } from "vitest";
import { submitReplacementOrder, tapForPayment, tapUntap } from "../game";
import { registerTokenDefinition } from "../cards";
import { shuffleFromAnywhereReplacement } from "../cards/abilities/shuffleFromAnywhereReplacement";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { restInPeace } from "../cards/sets/big/white.cards";
import { barbedSextant } from "../cards/sets/ice/colorless.cards";
import type { CardInstanceState, GameState, PendingCast } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
/** Grizzly Bears — the spell a payment tap pays for. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const PETAL = "test-12203-petal";
const SHUFFLE_PETAL = "test-12203-shuffle-petal";
const SHUFFLE_PETAL_REPLACEMENT = "test-12203-shuffle-petal-shuffle";
const SHUFFLE_SEXTANT = "test-12203-shuffle-sextant";

/** "{T}, Sacrifice this artifact: Add one mana of any color." (Lotus Petal) */
const petalAbility = {
    id: "petal-mana",
    oracleText: "{T}, Sacrifice this artifact: Add one mana of any color.",
    cost: { tap: true, sacrifice: true },
    useStack: false,
    manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
};

beforeAll(() => {
    registerTokenDefinition({
        id: PETAL,
        name: "Test Petal",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: [petalAbility],
    });
    registerTokenDefinition({
        id: SHUFFLE_PETAL,
        name: "Test Shuffle Petal",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: [petalAbility],
        replacementEffects: [
            shuffleFromAnywhereReplacement({
                id: SHUFFLE_PETAL_REPLACEMENT,
                oracleText:
                    "If Test Shuffle Petal would be put into a graveyard from anywhere, reveal it and shuffle it into its owner's library instead.",
            }),
        ],
    });
    // Barbed Sextant's mana ability and its next-upkeep draw, with the same
    // shuffle clause.
    const sextant = barbedSextant();
    registerTokenDefinition({
        id: SHUFFLE_SEXTANT,
        name: "Test Shuffle Sextant",
        rarity: "common",
        types: ["Artifact"],
        activatedAbilities: sextant.activatedAbilities,
        delayedTriggers: sextant.delayedTriggers,
        replacementEffects: [
            shuffleFromAnywhereReplacement({
                id: SHUFFLE_PETAL_REPLACEMENT,
                oracleText:
                    "If Test Shuffle Sextant would be put into a graveyard from anywhere, reveal it and shuffle it into its owner's library instead.",
            }),
        ],
    });
});

function card(
    defId: string,
    controller: string,
    id: string,
    zone: CardInstanceState["zone"] = "battlefield"
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: controller,
        ownerId: controller,
        zone,
    });
}

const REST_IN_PEACE = () => `rip|${restInPeace().replacementEffects![0].id}`;
const OWN_SHUFFLE = `petal|${SHUFFLE_PETAL_REPLACEMENT}`;

/** p1 holds priority with one petal (`petalDef`, id `petal`); p2 controls
 *  one Rest in Peace per id in `ripIds`. */
function board(
    petalDef: string,
    ripIds: string[],
    pendingCast?: PendingCast
): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [card(petalDef, "p1", "petal")],
                hand: pendingCast ? [card(BEARS, "p1", "spell", "hand")] : [],
                library: [card(BEARS, "p1", "lib-0", "library")],
            }),
            makePlayer("p2", {
                battlefield: ripIds.map((id) =>
                    card(restInPeace().id, "p2", id)
                ),
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        ...(pendingCast ? { pendingCast } : {}),
    });
}

const castOfOne = (): PendingCast => ({
    playerId: "p1",
    cardInstanceId: "spell",
    manaCost: { X: 1 },
    tappedLandIds: [],
});

type Ctx = Parameters<typeof runMutation>[1];

const tapAtPriority = (ctx: Ctx) =>
    runMutation<
        {
            gameId: Id<"games">;
            playerId: string;
            cardInstanceId: string;
            manaChoiceIndex?: number;
        },
        void
    >(
        tapUntap as unknown as Handler<
            {
                gameId: Id<"games">;
                playerId: string;
                cardInstanceId: string;
                manaChoiceIndex?: number;
            },
            void
        >,
        ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            cardInstanceId: "petal",
            manaChoiceIndex: 0,
        }
    );

type PaymentArgs = {
    gameId: Id<"games">;
    playerId: string;
    payments: { cardInstanceId: string; manaChoiceIndex?: number }[];
};

const tapToPay = (ctx: Ctx) =>
    runMutation<PaymentArgs, void>(
        tapForPayment as unknown as Handler<PaymentArgs, void>,
        ctx,
        {
            gameId: GAME_ID,
            playerId: "p1",
            payments: [{ cardInstanceId: "petal", manaChoiceIndex: 0 }],
        }
    );

type AnswerArgs = { gameId: Id<"games">; playerId: string; optionId: string };

const answer = (ctx: Ctx, optionId: string) =>
    runMutation<AnswerArgs, void>(
        submitReplacementOrder as unknown as Handler<AnswerArgs, void>,
        ctx,
        { gameId: GAME_ID, playerId: "p1", optionId }
    );

const zoneIds = (
    state: GameState,
    zone: "library" | "graveyard" | "exile" | "battlefield"
) => state.players[0][zone].map((c) => c.id);

/** The petal is still on the battlefield, no mana was added, and p1 is asked
 *  to order its own shuffle clause and Rest in Peace. */
function expectAskedBeforePaying(state: GameState) {
    const head = state.pendingChoices?.[0];
    expect(head?.kind).toBe("replacement-order");
    expect(head?.playerId).toBe("p1");
    expect(head?.replacementOrder?.resume).toBe("cost");
    expect(head?.options?.map((o) => o.id).sort()).toEqual(
        [OWN_SHUFFLE, REST_IN_PEACE()].sort()
    );
    expect(state.suspendedCostPayment?.commit).toBe("activation");
    expect(zoneIds(state, "battlefield")).toContain("petal");
    expect(state.players[0].manaPool.W).toBe(0);
}

describe("CR 616.1 / 605.3b — a mana ability's sacrifice paid at a priority tap (`tapUntap`)", () => {
    it("asks the petal's controller before the sacrifice is paid", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(SHUFFLE_PETAL, ["rip"])),
        ]);
        await tapAtPriority(stub.ctx);
        expectAskedBeforePaying(stub.state());
    });

    it("Rest in Peace first exiles the petal, and the mana is added", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(SHUFFLE_PETAL, ["rip"])),
        ]);
        await tapAtPriority(stub.ctx);
        await answer(stub.ctx, REST_IN_PEACE());
        const state = stub.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("petal");
        expect(zoneIds(state, "library")).not.toContain("petal");
        expect(state.players[0].manaPool.W).toBe(1);
        expect(state.pendingActivation).toBeUndefined();
        expect(state.suspendedCostPayment).toBeUndefined();
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("its own clause first shuffles the petal into the library", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(SHUFFLE_PETAL, ["rip"])),
        ]);
        await tapAtPriority(stub.ctx);
        await answer(stub.ctx, OWN_SHUFFLE);
        const state = stub.state();
        expect(zoneIds(state, "library")).toContain("petal");
        expect(zoneIds(state, "exile")).not.toContain("petal");
        expect(state.players[0].manaPool.W).toBe(1);
    });

    it("the resumed commit arms the source's delayed-trigger rider (CR 603.7a)", async () => {
        const seed = board(SHUFFLE_SEXTANT, ["rip"]);
        // Barbed Sextant's {1}.
        seed.players[0].manaPool.C = 1;
        const stub = makeMutationCtx("p1", [gameStateSeed(seed)]);
        await tapAtPriority(stub.ctx);
        expectAskedBeforePaying(stub.state());
        await answer(stub.ctx, OWN_SHUFFLE);
        const state = stub.state();
        expect(zoneIds(state, "library")).toContain("petal");
        expect(state.players[0].manaPool.W).toBe(1);
        expect(state.players[0].manaPool.C).toBe(0);
        expect(
            (state.delayedTriggers ?? []).map((d) => [
                d.controller,
                d.timing,
                d.payload?.sourceId,
            ])
        ).toEqual([["p1", "next-upkeep", "petal"]]);
    });

    it("two Rest in Peace exile it alike: the tap pays inline and nobody is asked", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(PETAL, ["rip1", "rip2"])),
        ]);
        await tapAtPriority(stub.ctx);
        const state = stub.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.pendingActivation).toBeUndefined();
        expect(zoneIds(state, "exile")).toContain("petal");
        expect(state.players[0].manaPool.W).toBe(1);
    });
});

describe("CR 616.1 / 605.3a — a mana ability's sacrifice paid at a payment tap (`tapForPayment`)", () => {
    it("asks the petal's controller before the sacrifice is paid, the cast still parked", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(SHUFFLE_PETAL, ["rip"], castOfOne())),
        ]);
        await tapToPay(stub.ctx);
        const state = stub.state();
        expectAskedBeforePaying(state);
        expect(state.pendingCast?.cardInstanceId).toBe("spell");
        expect(state.stack).toHaveLength(0);
    });

    it("the answer pays the sacrifice, adds the mana and the cast commits", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(SHUFFLE_PETAL, ["rip"], castOfOne())),
        ]);
        await tapToPay(stub.ctx);
        await answer(stub.ctx, OWN_SHUFFLE);
        const state = stub.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "library")).toContain("petal");
        expect(zoneIds(state, "exile")).not.toContain("petal");
        expect(state.pendingActivation).toBeUndefined();
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
    });

    it("two Rest in Peace exile it alike: the tap pays inline, the cast commits, nobody is asked", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(board(PETAL, ["rip1", "rip2"], castOfOne())),
        ]);
        await tapToPay(stub.ctx);
        const state = stub.state();
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(zoneIds(state, "exile")).toContain("petal");
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
    });
});
