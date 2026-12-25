// `sacrificeCostReduction` — "As an additional cost to cast this spell, you may
// sacrifice any number of nonland permanents. This spell costs {1} less to cast
// for each permanent sacrificed this way." (CR 601.2b, CR 601.2f, CR 701.21a —
// Rottenmouth Viper, issue #14046), through the registered `game.ts` mutations.

import { beforeAll, describe, expect, it } from "vitest";
import {
    announceCast,
    autoTapForPayment,
    cancelCast,
    selectCastExileCost,
    selectSacrifice,
    tapForPayment,
} from "../game";
import { preloadDefinitions } from "../cards/registry";
import { projectPublicState } from "../gameProjections";
import { getLegalActions } from "../gre/rules";
import type { GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
    type MutationStub,
} from "./gameMutationHarness.fixture";
import {
    REDUCED,
    REDUCED_AND_TAXED,
    REDUCED_TWICE,
    reductionBoard,
} from "./sacrificeCostReduction.fixture";

const GAME_ID = "game-1" as Id<"games">;

beforeAll(() =>
    preloadDefinitions([REDUCED, REDUCED_AND_TAXED, REDUCED_TWICE])
);

async function drive(h: MutationStub, mutation: unknown, args: object = {}) {
    await runMutation(mutation as Handler<unknown, void>, h.asUser("p1"), {
        gameId: GAME_ID,
        playerId: "p1",
        ...args,
    });
}

async function announced(state: GameState): Promise<MutationStub> {
    const h = makeMutationCtx("p1", [gameStateSeed(state)]);
    await drive(h, announceCast, { cardInstanceId: "spell" });
    return h;
}

const sacrifice = (h: MutationStub, ...cardInstanceIds: string[]) =>
    drive(h, selectCastExileCost, { cardInstanceIds });

const me = (h: MutationStub) => h.state().players[0]!;
const ids = (cards: readonly ({ id: string } | null)[]) =>
    cards.map((c) => c?.id);

describe("the picker (CR 601.2b, CR 701.21a)", () => {
    it("offers every nonland permanent the caster controls, cheapest first, no land and nothing of the opponent's", async () => {
        const h = await announced(
            reductionBoard({
                lands: 6,
                extras: ["Craw Wurm", "Grizzly Bears", "Ornithopter"],
            })
        );
        expect(h.state().pendingCast?.exileFromGraveyardChoice).toEqual({
            count: 0,
            excludeInstanceId: "spell",
            zone: "battlefield",
            candidateIds: ["x2", "x1", "x0"],
            offsetGeneric: { min: 0, max: 3 },
        });
    });

    it("asks nothing when there is nothing to sacrifice", async () => {
        const h = await announced(reductionBoard({ lands: 6 }));
        expect(h.state().pendingCast?.exileFromGraveyardChoice).toBeUndefined();
    });

    it("forces the count the mana can't cover, and never picks it silently", async () => {
        const h = await announced(
            reductionBoard({ lands: 5, extras: ["Grizzly Bears"] })
        );
        const choice = h.state().pendingCast?.exileFromGraveyardChoice;
        expect(choice?.offsetGeneric).toEqual({ min: 1, max: 1 });
        expect(choice?.pickedCardIds).toBeUndefined();
        await expect(sacrifice(h)).rejects.toThrow(/at least 1/);
    });

    it("counts each permanent for what it saves", async () => {
        const h = await announced(
            reductionBoard({
                lands: 3,
                extras: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears"],
                spell: REDUCED_TWICE.id,
            })
        );
        expect(
            h.state().pendingCast?.exileFromGraveyardChoice?.offsetGeneric
        ).toEqual({ min: 2, max: 3, perCard: 2 });
    });

    it("refuses a land, a permanent of the opponent's and the same one twice", async () => {
        const h = await announced(
            reductionBoard({ lands: 6, extras: ["Grizzly Bears"] })
        );
        await expect(sacrifice(h, "land0")).rejects.toThrow(/can't be/);
        await expect(sacrifice(h, "theirs")).rejects.toThrow(/can't be/);
        await expect(sacrifice(h, "x0", "x0")).rejects.toThrow(/Duplicate/);
    });
});

describe("beside a mandatory sacrifice (CR 601.2h)", () => {
    const board = () =>
        reductionBoard({
            lands: 6,
            extras: ["Grizzly Bears", "Grizzly Bears", "Ornithopter"],
            spell: REDUCED_AND_TAXED.id,
        });

    it("one permanent can't pay both costs", async () => {
        const h = await announced(board());
        await drive(h, selectSacrifice, { cardInstanceId: "x0" });
        await expect(sacrifice(h, "x0", "x1")).rejects.toThrow(/can't be/);
    });

    it("both costs are paid at commit, each with its own permanents", async () => {
        const h = await announced(board());
        await drive(h, selectSacrifice, { cardInstanceId: "x0" });
        await sacrifice(h, "x1");
        await drive(h, autoTapForPayment);
        expect(ids(h.state().stack)).toEqual(["spell"]);
        expect(ids(me(h).graveyard).sort()).toEqual(["x0", "x1"]);
        expect(ids(me(h).battlefield)).toContain("x2");
    });

    it("the reduction may be answered first", async () => {
        const h = await announced(board());
        await sacrifice(h, "x1");
        await drive(h, selectSacrifice, { cardInstanceId: "x0" });
        await drive(h, autoTapForPayment);
        expect(ids(me(h).graveyard).sort()).toEqual(["x0", "x1"]);
    });
});

describe("the payment (CR 601.2f, CR 601.2h)", () => {
    it("takes {1} off per permanent and sacrifices them only at commit", async () => {
        const h = await announced(
            reductionBoard({
                lands: 4,
                extras: ["Grizzly Bears", "Ornithopter", "Craw Wurm"],
            })
        );
        await sacrifice(h, "x0", "x1");
        expect(h.state().pendingCast?.manaCost).toMatchObject({
            X: 3,
            B: 1,
        });
        expect(ids(me(h).graveyard)).toEqual([]);
        await drive(h, autoTapForPayment);
        expect(h.state().pendingCast).toBeUndefined();
        expect(ids(h.state().stack)).toEqual(["spell"]);
        expect(ids(me(h).graveyard).sort()).toEqual(["x0", "x1"]);
        expect(ids(me(h).exile)).toEqual([]);
        expect(ids(me(h).battlefield)).toContain("x2");
    });

    it("lets the caster sacrifice more than the generic cost, which stops at zero", async () => {
        const h = await announced(
            reductionBoard({
                lands: 1,
                extras: Array.from({ length: 6 }, () => "Grizzly Bears"),
            })
        );
        await sacrifice(h, "x0", "x1", "x2", "x3", "x4", "x5");
        expect(h.state().pendingCast?.manaCost).toMatchObject({
            X: 0,
            B: 1,
        });
        await drive(h, autoTapForPayment);
        expect(me(h).graveyard).toHaveLength(6);
    });

    it("sacrificing none pays the full cost", async () => {
        const h = await announced(
            reductionBoard({ lands: 6, extras: ["Grizzly Bears"] })
        );
        await sacrifice(h);
        await drive(h, autoTapForPayment);
        expect(ids(h.state().stack)).toEqual(["spell"]);
        expect(ids(me(h).battlefield)).toContain("x0");
    });

    it("cancelling returns everything", async () => {
        const h = await announced(
            reductionBoard({ lands: 5, extras: ["Grizzly Bears"] })
        );
        await sacrifice(h, "x0");
        await drive(h, cancelCast);
        expect(ids(me(h).battlefield)).toContain("x0");
        expect(ids(me(h).hand)).toEqual(["spell"]);
    });

    it("a permanent taps for mana first and is sacrificed after (CR 601.2g)", async () => {
        const h = await announced(
            reductionBoard({ lands: 4, extras: ["Sol Ring"] })
        );
        await sacrifice(h, "x0");
        await drive(h, tapForPayment, {
            payments: [{ cardInstanceId: "x0" }],
        });
        await drive(h, autoTapForPayment);
        expect(ids(h.state().stack)).toEqual(["spell"]);
        expect(ids(me(h).graveyard)).toEqual(["x0"]);
    });

    it("auto-tap never spends a Treasure already given up for the reduction", async () => {
        const h = await announced(reductionBoard({ lands: 5, treasures: 2 }));
        await sacrifice(h, "t0");
        await drive(h, autoTapForPayment);
        expect(ids(h.state().stack)).toEqual(["spell"]);
        expect(ids(me(h).battlefield)).toContain("t1");
        expect(ids(me(h).battlefield)).not.toContain("t0");
    });
});

describe("a mana ability that sacrifices its source (CR 601.2g)", () => {
    it("Chromatic Star may be given up, its ability unused", async () => {
        const h = await announced(
            reductionBoard({ lands: 5, extras: ["Chromatic Star"] })
        );
        await sacrifice(h, "x0");
        await drive(h, autoTapForPayment);
        expect(ids(h.state().stack)).toContain("spell");
        expect(ids(me(h).graveyard)).toEqual(["x0"]);
    });
});

describe("castability (CR 601.2h) on the wire", () => {
    const castable = (state: GameState) => {
        const player = state.players[0]!;
        const actions = getLegalActions(state, player, player.hand[0]!);
        const seen = projectPublicState(state, 1, "p1").players.find(
            (p) => p.id === "p1"
        )!;
        expect(seen.hand[0]!.legalActions?.includes("cast")).toBe(
            actions.includes("cast")
        );
        return actions.includes("cast");
    };

    it("a sacrifice makes up for one missing land", () => {
        expect(castable(reductionBoard({ lands: 5 }))).toBe(false);
        expect(
            castable(reductionBoard({ lands: 5, extras: ["Grizzly Bears"] }))
        ).toBe(true);
    });

    it("never pays the coloured pip", () => {
        expect(
            castable(
                reductionBoard({
                    lands: 0,
                    extras: Array.from({ length: 6 }, () => "Grizzly Bears"),
                })
            )
        ).toBe(false);
    });

    it.each([
        ["a sacrifice-for-mana ability with no tap", "Blood Pet"],
        ["one more, on a creature that just came down", "Wild Cantor"],
        ["a mana ability that costs a mana itself", "Chromatic Star"],
    ])(
        "%s adds no mana of its own, so it counts as a sacrifice",
        (_n, name) => {
            expect(castable(reductionBoard({ lands: 4, extras: [name] }))).toBe(
                false
            );
            expect(castable(reductionBoard({ lands: 5, extras: [name] }))).toBe(
                true
            );
        }
    );

    it("counts a Treasure once: as a mana or as a sacrifice, never both", () => {
        expect(castable(reductionBoard({ lands: 4, treasures: 1 }))).toBe(
            false
        );
        expect(castable(reductionBoard({ lands: 4, treasures: 2 }))).toBe(true);
    });
});
