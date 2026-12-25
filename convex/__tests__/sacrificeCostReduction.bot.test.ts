// Bot reachability for `sacrificeCostReduction` (CR 601.2f, CR 701.21a — issue
// #14046): the enumerator takes the FORCED number of sacrifices off the tap
// plan, the search pays exactly those permanents, and the live picker answers
// with the same ones.

import { beforeAll, describe, expect, it } from "vitest";
import { preloadDefinitions } from "../cards/registry";
import { projectPublicState } from "../gameProjections";
import { applyMoveForSearch } from "../gre/applyMove";
import { enumerateMoves, type Move } from "../gre/moves";
import { buildDelveExileChoice } from "../gre/payWith";
import { castExileViewFor, chooseCastExileCost } from "../gre/paymentPicks";
import type { GameState } from "../gre/state";
import { buildBotView } from "../../src/lib/ai/bot-view";
import {
    REDUCED,
    REDUCED_TWICE,
    reductionBoard,
} from "./sacrificeCostReduction.fixture";

beforeAll(() => preloadDefinitions([REDUCED, REDUCED_TWICE]));

const cast = (state: GameState) =>
    enumerateMoves(state, "p1").find(
        (m): m is Extract<Move, { kind: "cast-spell" }> =>
            m.kind === "cast-spell" && m.cardInstanceId === "spell"
    );

const ids = (cards: readonly { id: string }[]) => cards.map((c) => c.id).sort();

/** The search's own application of the cast, one ply. */
function searched(state: GameState): GameState {
    const move = cast(state);
    if (!move) throw new Error("the cast is not enumerated");
    return applyMoveForSearch(state, "p1", move);
}

describe("the Bot casts a spell its lands alone can't pay (CR 601.2f)", () => {
    it("is enumerated once the missing mana can be sacrificed for", () => {
        expect(cast(reductionBoard({ lands: 4 }))).toBeUndefined();
        expect(
            cast(reductionBoard({ lands: 4, extras: ["Grizzly Bears"] }))
        ).toBeUndefined();
        expect(
            cast(
                reductionBoard({
                    lands: 4,
                    extras: ["Grizzly Bears", "Ornithopter"],
                })
            )?.tapPlan
        ).toHaveLength(4);
    });

    it("counts a Treasure once", () => {
        expect(
            cast(reductionBoard({ lands: 4, treasures: 1 }))
        ).toBeUndefined();
        expect(cast(reductionBoard({ lands: 4, treasures: 2 }))).toBeDefined();
    });
});

describe("the search pays the sacrifice (CR 601.2h, CR 701.21a)", () => {
    it("gives up the cheapest forced permanents and keeps the rest", () => {
        const world = searched(
            reductionBoard({
                lands: 4,
                extras: ["Craw Wurm", "Grizzly Bears", "Ornithopter"],
            })
        );
        const me = world.players[0]!;
        expect(ids(me.graveyard)).toEqual(["x1", "x2"]);
        expect(ids(me.exile)).toEqual([]);
        expect(ids(me.battlefield)).toContain("x0");
    });

    it("gives up nothing the mana can pay for", () => {
        const world = searched(
            reductionBoard({ lands: 6, extras: ["Grizzly Bears"] })
        );
        expect(world.players[0]!.graveyard).toEqual([]);
    });

    it("counts what each permanent saves", () => {
        const world = searched(
            reductionBoard({
                lands: 2,
                extras: ["Grizzly Bears", "Grizzly Bears", "Grizzly Bears"],
                spell: REDUCED_TWICE.id,
            })
        );
        expect(world.players[0]!.graveyard).toHaveLength(2);
    });

    it("taps a mana creature before giving it up (CR 601.2g)", () => {
        const world = searched(
            reductionBoard({ lands: 4, extras: ["Llanowar Elves"] })
        );
        expect(ids(world.players[0]!.graveyard)).toEqual(["x0"]);
    });
});

describe("the parked picker", () => {
    it("the live Bot answers with the permanents the search gave up", () => {
        const state = reductionBoard({
            lands: 4,
            extras: ["Craw Wurm", "Grizzly Bears", "Ornithopter"],
        });
        const spell = state.players[0]!.hand[0]!;
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: { X: 5, B: 1 },
            tappedLandIds: [],
            exileFromGraveyardChoice: buildDelveExileChoice(
                state.players[0]!,
                spell,
                { X: 5, B: 1 },
                "spell",
                2
            ),
        };
        const live = buildBotView(
            projectPublicState(state, 1, "p1"),
            "p1"
        ).castExileChoice;
        expect(live).toEqual(
            castExileViewFor(
                state.players[0]!,
                state.pendingCast.exileFromGraveyardChoice
            )
        );
        expect(chooseCastExileCost(live!).sort()).toEqual(["x1", "x2"]);
    });
});
