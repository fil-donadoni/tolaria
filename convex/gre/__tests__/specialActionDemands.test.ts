// Smart Auto-Tap Demands on a special action's mana payment (CR 116.2, PRD #472
// / ADR 0034, issue #12760). A special action that costs mana — the
// companion summon (CR 702.139a),
// foretell (CR 702.143a),
// suspend (CR 702.62a),
// plot (CR 702.170a),
// and turning a morph face up (CR 702.37e) —
// is paid by the same smart solver a cast is, and must preserve the same
// Demands a cast does: the
// payer's other castable hand spells, filtered by timing (CR 307.1). Driven
// through each action's real mutation.
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, withTemporaryDefinitionAsync } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    foretellCard,
    plotCard,
    summonCompanion,
    suspendCard,
    turnPermanentFaceUp,
} from "../../game";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { turnFaceDown } from "../faceDown";
import { NO_BOARD_LAYER_VIEW } from "../layers";
import { getPlayer, type CardInstanceState, type GameState } from "../state";

const ISLAND = getCardByName("Island").id;
const MOUNTAIN = getCardByName("Mountain").id;
const PLAINS = getCardByName("Plains").id;
const LUTRI = getCardByName("Lutri, the Spellchaser").id;
const BEHOLD = getCardByName("Behold the Multiverse").id;
const ANGEL = getCardByName("Exalted Angel").id;

/** {U} instant: the Demand every scenario below must keep payable. */
const BLUE_INSTANT: CardDefinition = {
    id: "test-demand-blue-instant",
    name: "Test Demand Blue Instant",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Instant"],
    effects: [{ op: "gainLife", player: "controller", amount: 1 }],
};

/** {U} sorcery: a Demand only at the payer's sorcery timing. */
const BLUE_SORCERY: CardDefinition = {
    ...BLUE_INSTANT,
    id: "test-demand-blue-sorcery",
    name: "Test Demand Blue Sorcery",
    types: ["Sorcery"],
};

/** {2}{R} sorcery, Plot {2}. */
const PLOTTER: CardDefinition = {
    ...BLUE_INSTANT,
    id: "test-demand-plotter",
    name: "Test Demand Plotter",
    manaCost: { X: 2, R: 1 },
    types: ["Sorcery"],
    plot: { X: 2 },
};

/** {U} sorcery, Plot {2}: castable from hand, so a Demand unless it is the
 *  card being plotted. */
const BLUE_PLOTTER: CardDefinition = {
    ...BLUE_INSTANT,
    id: "test-demand-blue-plotter",
    name: "Test Demand Blue Plotter",
    types: ["Sorcery"],
    plot: { X: 2 },
};

/** {2}{R} sorcery, Suspend 2—{2}. */
const SUSPENDER: CardDefinition = {
    ...BLUE_INSTANT,
    id: "test-demand-suspender",
    name: "Test Demand Suspender",
    manaCost: { X: 2, R: 1 },
    types: ["Sorcery"],
    staticAbilities: ["suspend 2"],
    suspend: { X: 2 },
};

function withCards<T>(fn: () => Promise<T>): Promise<T> {
    return withTemporaryDefinitionAsync(BLUE_INSTANT, () =>
        withTemporaryDefinitionAsync(BLUE_SORCERY, () =>
            withTemporaryDefinitionAsync(PLOTTER, () =>
                withTemporaryDefinitionAsync(BLUE_PLOTTER, () =>
                    withTemporaryDefinitionAsync(SUSPENDER, fn)
                )
            )
        )
    );
}

function own(
    cardId: string,
    id: string,
    zone: CardInstanceState["zone"]
): CardInstanceState {
    return makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone,
    });
}

/** p1, active in their precombat main with priority and an empty stack: the
 *  ONLY blue source first on the battlefield, then `mountains` Mountains;
 *  `hand` in hand. */
function board(
    hand: CardInstanceState[],
    mountains: number,
    extra: CardInstanceState[] = []
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand,
                battlefield: [
                    ...extra,
                    own(ISLAND, "island", "battlefield"),
                    ...Array.from({ length: mountains }, (_, i) =>
                        own(MOUNTAIN, `mountain${i}`, "battlefield")
                    ),
                ],
                library: Array.from({ length: 4 }, (_, i) =>
                    own(MOUNTAIN, `lib${i}`, "library")
                ),
            }),
            makePlayer("p2", {
                library: Array.from({ length: 4 }, (_, i) =>
                    makeInstance(MOUNTAIN, {
                        id: `p2lib${i}`,
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "library",
                    })
                ),
            }),
        ],
    });
    state.turn = 3;
    return state;
}

type Args = { gameId: Id<"games">; playerId: string; cardInstanceId?: string };

async function run(
    state: GameState,
    mutation: unknown,
    cardInstanceId?: string
): Promise<GameState> {
    const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
    await runMutation<Args, void>(mutation, harness.ctx, {
        gameId: "game-1" as Id<"games">,
        playerId: "p1",
        ...(cardInstanceId === undefined ? {} : { cardInstanceId }),
    });
    return harness.state();
}

const islandTapped = (state: GameState) =>
    getPlayer(state, "p1").battlefield.find((c) => c.id === "island")!
        .isTapped === true;

const bolt = () => own(BLUE_INSTANT.id, "demand", "hand");

describe("special-action Auto-Tap preserves Demands (CR 116.2, ADR 0034)", () => {
    it("companion summon {3} leaves the Island for a {U} instant in hand (CR 702.139a)", async () => {
        await withCards(async () => {
            const state = board([bolt()], 3);
            getPlayer(state, "p1").companion = {
                instance: own(LUTRI, "lutri", "hand"),
                used: false,
            };
            const after = await run(state, summonCompanion);
            expect(getPlayer(after, "p1").companion?.used).toBe(true);
            expect(islandTapped(after)).toBe(false);
        });
    });

    it("companion summon is still paid when no plan preserves the Demand", async () => {
        await withCards(async () => {
            const state = board([bolt()], 2);
            getPlayer(state, "p1").companion = {
                instance: own(LUTRI, "lutri", "hand"),
                used: false,
            };
            const after = await run(state, summonCompanion);
            expect(getPlayer(after, "p1").companion?.used).toBe(true);
            expect(islandTapped(after)).toBe(true);
        });
    });

    it("foretell {2} leaves the Island for a {U} instant in hand (CR 702.143a)", async () => {
        await withCards(async () => {
            const state = board([own(BEHOLD, "omen", "hand"), bolt()], 2);
            const after = await run(state, foretellCard, "omen");
            expect(getPlayer(after, "p1").exile.map((c) => c.id)).toEqual([
                "omen",
            ]);
            expect(islandTapped(after)).toBe(false);
        });
    });

    it("plot {2} leaves the Island for a {U} instant in hand (CR 702.170a)", async () => {
        await withCards(async () => {
            const state = board([own(PLOTTER.id, "plot", "hand"), bolt()], 2);
            const after = await run(state, plotCard, "plot");
            expect(getPlayer(after, "p1").exile.map((c) => c.id)).toEqual([
                "plot",
            ]);
            expect(islandTapped(after)).toBe(false);
        });
    });

    it("the card the action moves is not a Demand on its own payment (CR 702.170a)", async () => {
        await withCards(async () => {
            // The plotted {U} sorcery leaves the hand: nothing else needs the
            // Island, so the plan taps it exactly as with no Demand at all.
            const state = board([own(BLUE_PLOTTER.id, "plot", "hand")], 2);
            const after = await run(state, plotCard, "plot");
            expect(getPlayer(after, "p1").exile.map((c) => c.id)).toEqual([
                "plot",
            ]);
            expect(islandTapped(after)).toBe(true);
        });
    });

    it("suspend {2} leaves the Island for a {U} instant in hand (CR 702.62a)", async () => {
        await withCards(async () => {
            const state = board([own(SUSPENDER.id, "susp", "hand"), bolt()], 2);
            const after = await run(state, suspendCard, "susp");
            expect(getPlayer(after, "p1").exile.map((c) => c.id)).toEqual([
                "susp",
            ]);
            expect(islandTapped(after)).toBe(false);
        });
    });

    it("turning a morph face up for {2}{W}{W} leaves the Island for a {U} instant (CR 702.37e)", async () => {
        await withCards(async () => {
            const angel = own(ANGEL, "morphed", "battlefield");
            turnFaceDown(NO_BOARD_LAYER_VIEW, angel, "morph");
            const state = board([bolt()], 2, [
                angel,
                own(PLAINS, "plains0", "battlefield"),
                own(PLAINS, "plains1", "battlefield"),
            ]);
            const after = await run(state, turnPermanentFaceUp, "morphed");
            const turned = getPlayer(after, "p1").battlefield.find(
                (c) => c.id === "morphed"
            )!;
            expect(turned.faceDown).toBeFalsy();
            expect(islandTapped(after)).toBe(false);
        });
    });

    it("a sorcery-speed hand spell is a Demand at sorcery timing (CR 307.1)", async () => {
        await withCards(async () => {
            const state = board(
                [
                    own(BEHOLD, "omen", "hand"),
                    own(BLUE_SORCERY.id, "demand", "hand"),
                ],
                2
            );
            const after = await run(state, foretellCard, "omen");
            expect(islandTapped(after)).toBe(false);
        });
    });

    it("a sorcery-speed hand spell is NOT a Demand outside sorcery timing (CR 307.1)", async () => {
        await withCards(async () => {
            const state = board(
                [
                    own(BEHOLD, "omen", "hand"),
                    own(BLUE_SORCERY.id, "demand", "hand"),
                ],
                2
            );
            // Own turn, beginning of combat: foretell is legal (CR 702.143a)
            // but the sorcery is not castable, so it reserves nothing and the
            // plan taps the Island exactly as it would with no Demand at all.
            state.phase = "BEGINNING_OF_COMBAT";
            const after = await run(state, foretellCard, "omen");
            expect(islandTapped(after)).toBe(true);
        });
    });
});
