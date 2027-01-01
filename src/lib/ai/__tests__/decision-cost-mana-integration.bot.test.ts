// Bot full path for a decision-cost mana ability (issue #3990): enumerated
// Move -> `executeMove` -> the REAL `game.ts` mutations, against the search's
// own application of the same Move.
//
//   605.1a  "Sacrifice a creature: Add {C}{C}." is a mana ability.
//   605.3a  It may be activated whenever its controller holds priority.
//   605.3b  It does not use the stack: the mana is in the pool at once.
//   118.3   Its cost gives up a creature the player CHOOSES.
//
// `tapUntap` parks the Altar's activation on the cost-pick window
// (`beginNonStackFilterCostActivation`), `selectSacrifice` names the victim the
// Move carries and commits the mana inline. What this proves that the GRE test
// cannot: the server accepts the Move's realisation, lands on the position the
// search scored (same victim gone, same pool, same untapped Altar), and the
// floated mana pays the spell that made the Move worth proposing.

import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import {
    announceCast,
    selectActivationDiscardCost,
    selectSacrifice,
    selectTargets,
    tapForPayment,
    tapUntap,
} from "@convex/game";
import {
    makeMutationCtx,
    runMutation,
    gameStateSeed,
    type Handler,
    type Row,
} from "@convex/__tests__/gameMutationHarness.fixture";
import type { GameState } from "@convex/gre/state";
import { enumerateMoves, type Move } from "@convex/gre/moves";
import { applyMoveForSearch } from "@convex/gre/applyMove";
import { buildPositionFromSpec } from "@convex/gre/ai/blade/build";
import type { Id } from "@convex/_generated/dataModel";
import { executeMove, type MoveMutations } from "../executor";
import { positionNamed } from "@convex/gre/ai/blade/__tests__/mechanismBoards.helper";

const GAME_ID = "game-1" as Id<"games">;
const LETHAL_LABEL =
    "decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)";
const LAVA_AXE = getCardByName("Lava Axe").id;

/** The lethal entry's board with a Hill Giant in place of one Bears: two
 *  victims the engine tells apart, so the server asks for the pick and the
 *  Move's `costPicks` answers it. */
function position(): GameState {
    const scenario = positionNamed(LETHAL_LABEL);
    if (!scenario) throw new Error("missing blade entry");
    return buildPositionFromSpec(
        {
            ...scenario.spec,
            cards: [
                { name: "Ashnod's Altar", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "battlefield" },
                {
                    name: "Grizzly Bears",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: true,
                },
                {
                    name: "Hill Giant",
                    owner: "me",
                    zone: "battlefield",
                    summoningSick: true,
                },
                { name: "Lava Axe", owner: "me", zone: "hand" },
            ],
        },
        scenario.setup,
        LETHAL_LABEL
    );
}

type Ctx = Parameters<typeof runMutation>[1];
const real =
    (handler: unknown, ctx: Ctx, calls: string[], name: string) =>
    async (args: Record<string, unknown>) => {
        calls.push(name);
        await runMutation(
            handler as Handler<Record<string, unknown>, void>,
            ctx,
            { gameId: GAME_ID, ...args }
        );
    };

/** `MoveMutations` bound to the REGISTERED handlers this flow uses; every
 *  other mutation throws. */
function serverMutations(ctx: Ctx, calls: string[]): MoveMutations {
    return new Proxy(
        {
            tapUntap: real(tapUntap, ctx, calls, "tapUntap"),
            selectSacrifice: real(
                selectSacrifice,
                ctx,
                calls,
                "selectSacrifice"
            ),
            selectActivationDiscardCost: real(
                selectActivationDiscardCost,
                ctx,
                calls,
                "selectActivationDiscardCost"
            ),
            announceCast: real(announceCast, ctx, calls, "announceCast"),
            selectTargets: real(selectTargets, ctx, calls, "selectTargets"),
            tapForPayment: real(tapForPayment, ctx, calls, "tapForPayment"),
        } as Record<string, unknown>,
        {
            get(target, key: string) {
                if (key in target) return target[key];
                return () => {
                    throw new Error(`unexpected mutation ${key}`);
                };
            },
        }
    ) as unknown as MoveMutations;
}

async function execute(
    rows: Row[],
    move: Move,
    bot: string,
    calls: string[]
): Promise<{ rows: Row[]; state: GameState }> {
    const stub = makeMutationCtx(bot, rows);
    await executeMove(move, {
        gameId: GAME_ID,
        botId: bot,
        mutations: serverMutations(stub.ctx, calls),
    });
    return { rows: stub.savedRows(), state: stub.state() };
}

const defIdOf = (c: { card: unknown }) => (c.card as { id?: string }).id;

/** What the activation changes, and nothing it does not. */
function footprint(state: GameState) {
    const me = state.players[0];
    return {
        battlefield: me.battlefield
            .map((c) => `${c.id}:${c.isTapped ? "T" : "U"}`)
            .sort(),
        graveyard: me.graveyard.map((c) => c.id).sort(),
        pool: Object.fromEntries(
            Object.entries(me.manaPool).filter(([, n]) => n > 0)
        ),
        stack: state.stack.length,
        priority: state.priorityPlayerId,
    };
}

describe("the Bot activates a decision-cost mana ability through the real mutations (CR 605.1a / 605.3b, issue #3990)", () => {
    it("the server lands on the position the search scored, and the floated mana casts Lava Axe", async () => {
        let state = position();
        let rows = [gameStateSeed(state)];
        const bot = state.players[0].id;
        const calls: string[] = [];

        for (let activation = 0; activation < 2; activation++) {
            const move = enumerateMoves(state, bot).find(
                (m) => m.kind === "activate-mana-ability"
            );
            expect(move).toBeDefined();
            const searched = footprint(applyMoveForSearch(state, bot, move!));
            calls.length = 0;
            ({ rows, state } = await execute(rows, move!, bot, calls));
            expect(state.pendingActivation).toBeUndefined();
            expect(footprint(state)).toEqual(searched);
            expect(calls[0]).toBe("tapUntap");
        }
        // The first activation named its victim: two distinguishable
        // creatures put the pick to the payer.
        expect(state.players[0].manaPool.C).toBe(4);
        expect(
            state.players[0].battlefield.some((c) =>
                c.types.includes("Creature")
            )
        ).toBe(false);

        const cast = enumerateMoves(state, bot).find(
            (m) => m.kind === "cast-spell"
        );
        expect(cast).toBeDefined();
        calls.length = 0;
        ({ rows, state } = await execute(rows, cast!, bot, calls));
        expect(state.pendingCast).toBeUndefined();
        expect(state.stack.map(defIdOf)).toEqual([LAVA_AXE]);
        expect(
            Object.values(state.players[0].manaPool).reduce((s, n) => s + n, 0)
        ).toBe(0);
    });

    it("a board with a choice of victim realises the Move's pick through selectSacrifice", async () => {
        const state = position();
        const bot = state.players[0].id;
        const move = enumerateMoves(state, bot).find(
            (m) => m.kind === "activate-mana-ability"
        );
        expect(
            move?.kind === "activate-mana-ability" &&
                move.costPicks?.sacrificeIds?.length === 1
        ).toBe(true);
        const calls: string[] = [];
        await execute([gameStateSeed(state)], move!, bot, calls);
        expect(calls).toEqual(["tapUntap", "selectSacrifice"]);
    });

    it("a filtered discard (Skirge Familiar) realises the Move's discard through selectActivationDiscardCost", async () => {
        const scenario = positionNamed(LETHAL_LABEL);
        const state = buildPositionFromSpec(
            {
                ...scenario.spec,
                cards: [
                    {
                        name: "Skirge Familiar",
                        owner: "me",
                        zone: "battlefield",
                    },
                    { name: "Swamp", owner: "me", zone: "battlefield" },
                    { name: "Drudge Skeletons", owner: "me", zone: "hand" },
                    { name: "Lava Axe", owner: "me", zone: "hand" },
                ],
            },
            scenario.setup,
            "decision-cost discard"
        );
        const bot = state.players[0].id;
        const axe = state.players[0].hand.find(
            (c) => defIdOf(c) === LAVA_AXE
        )!.id;
        const move = enumerateMoves(state, bot).find(
            (m) =>
                m.kind === "activate-mana-ability" &&
                m.costPicks?.discardIds?.[0] === axe
        );
        expect(move).toBeDefined();
        const searched = footprint(applyMoveForSearch(state, bot, move!));
        const calls: string[] = [];
        const after = await execute([gameStateSeed(state)], move!, bot, calls);
        expect(calls).toEqual(["tapUntap", "selectActivationDiscardCost"]);
        expect(after.state.pendingActivation).toBeUndefined();
        expect(footprint(after.state)).toEqual(searched);
        expect(after.state.players[0].manaPool.B).toBe(1);
    });
});
