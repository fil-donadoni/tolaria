// Web-slinging, the Bot's cast GRE → game.ts (CR 702.188a, issue #14347): an
// alternative cost with BOTH a mana leg and a permanent leg whose filter reads
// the tapped state. The enumerated Move must exist, name a tapped creature, and
// the live mutations must accept exactly what it names.

import { describe, expect, it } from "vitest";
import { announceCast, selectSacrifice, selectTargets } from "../game";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../cards";
import type { CardDefinition } from "../cards/types";
import { enumerateMoves, type Move } from "../gre/moves";
import { applyMoveForSearch } from "../gre/applyMove";
import type { GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const GAME_ID = "game-1" as Id<"games">;
const ISLAND = getCardByName("Island").id;
const BEARS = getCardByName("Grizzly Bears").id;
const BIRDS = getCardByName("Birds of Paradise").id;
const ELEMENTAL = getCardByName("Air Elemental").id;
const BOLT = getCardByName("Lightning Bolt").id;

const PROBE_ID = "test:web-slinging-path-probe";
const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Web-slinging Path Probe",
    manaCost: { X: 1, U: 1 },
    types: ["Instant"],
    alternativeCosts: [
        {
            id: "web-slinging",
            description: "Web-slinging {U}",
            mana: { U: 1 },
            permanent: {
                action: "return",
                filter: { types: "Creature", tapped: true },
                count: 1,
            },
        },
    ],
    targetRequirement: {
        type: "spell",
        count: 1,
        spellStackKind: "spell-or-triggered-ability",
        spellTypeFilter: ["Instant", "Sorcery"],
    },
    effects: [{ op: "counter", target: { target: 0 } }],
};
registerTokenDefinition(probe);

type CastMove = Extract<Move, { kind: "cast-spell" }>;

/** p2's Lightning Bolt is on the stack; p1 answers with ONE untapped Island
 *  (never the printed {1}{U}) and the given creatures. */
function board(creatures: { def: string; id: string; tapped: boolean }[]) {
    const mine = (id: string, def: string, tapped: boolean) =>
        makeInstance(def, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isTapped: tapped,
        });
    const state = makeState({
        activePlayerId: "p2",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(PROBE_ID, {
                        id: "probe",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    mine("island", ISLAND, false),
                    ...creatures.map((c) => mine(c.id, c.def, c.tapped)),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    state.stack = [
        {
            ...makeInstance(BOLT, {
                id: "bolt",
                controllerId: "p2",
                ownerId: "p2",
                zone: "stack",
            }),
            castById: "p2",
            targets: [{ type: "player", id: "p1" }],
        },
    ];
    return state;
}

const webCasts = (state: GameState) =>
    enumerateMoves(state, "p1").filter(
        (m): m is CastMove =>
            m.kind === "cast-spell" && m.cardInstanceId === "probe"
    );

describe("Web-slinging — Bot cast path (CR 702.188a)", () => {
    it("no tapped creature: no cast is enumerated", () => {
        expect(
            webCasts(board([{ def: BEARS, id: "bears", tapped: false }]))
        ).toEqual([]);
    });

    it("a creature tapped for the mana leg is never returned in place of the announced one", () => {
        // Birds of Paradise is the only {U}: tapping it makes a second tapped
        // creature, which the announcement never offered.
        const state = board([
            { def: BIRDS, id: "birds", tapped: false },
            { def: BEARS, id: "tapped-bears", tapped: true },
        ]);
        state.players[0].battlefield = state.players[0].battlefield.filter(
            (c) => c.id !== "island"
        );
        const move = webCasts(state)[0];
        if (!move) throw new Error("the web-slinging cast is not enumerated");
        expect(move.tapPlan.map((t) => t.cardInstanceId)).toEqual(["birds"]);
        // The server auto-resolves the one candidate: nothing to submit.
        expect(move.castCostPicks?.sacrificeIds).toBeUndefined();
        const after = applyMoveForSearch(state, "p1", move).players[0];
        expect(after.battlefield.map((c) => c.id)).toEqual(["birds"]);
        expect(after.hand.map((c) => c.id)).toEqual(["tapped-bears"]);
    });

    it("the enumerated cast pays {U} and a tapped creature, live and in the search alike", async () => {
        const state = board([
            { def: BEARS, id: "untapped-bears", tapped: false },
            { def: BEARS, id: "tapped-bears", tapped: true },
            { def: ELEMENTAL, id: "tapped-elemental", tapped: true },
        ]);
        const move = webCasts(state)[0];
        if (!move) throw new Error("the web-slinging cast is not enumerated");
        expect(move.alternativeCostId).toBe("web-slinging");
        // A real choice between two tapped creatures: the Move names one.
        const picks = move.castCostPicks?.sacrificeIds ?? [];
        expect(picks).toEqual(["tapped-bears"]);

        const predicted = applyMoveForSearch(state, "p1", move);
        expect(predicted.players[0].hand.map((c) => c.id)).toContain(picks[0]);

        const floating = structuredClone(state);
        floating.players[0].manaPool.U = 1;
        const harness = makeMutationCtx("p1", [gameStateSeed(floating)]);
        const run = (fn: unknown, args: Record<string, unknown>) =>
            runMutation(
                fn as Handler<Record<string, unknown>, void>,
                harness.ctx,
                {
                    gameId: GAME_ID,
                    playerId: "p1",
                    ...args,
                }
            );
        await run(announceCast, {
            cardInstanceId: "probe",
            alternativeCostId: "web-slinging",
        });
        if (harness.state().pendingTarget) {
            await run(selectTargets, {
                targets: move.targets.map((t) => ({
                    targetType: t.type,
                    targetId: t.id,
                })),
            });
        }
        // An untapped creature is refused (CR 702.188a), the named one pays.
        await expect(
            run(selectSacrifice, { cardInstanceId: "untapped-bears" })
        ).rejects.toThrow();
        await run(selectSacrifice, { cardInstanceId: picks[0] });

        const live = harness.state();
        expect(live.stack.map((i) => i.id)).toEqual(["bolt", "probe"]);
        expect(live.players[0].hand.map((c) => c.id)).toEqual(["tapped-bears"]);
        expect(live.players[0].manaPool.U).toBe(0);
    });
});
