// CR 701.4a behold — the full path (issue #10531): Theorist's Sanctum played
// through the REGISTERED `game.ts` mutations on the stub `MutationCtx`
// (`playCard` → the land-entry behold choice → `submitLandEntryChoice` with
// the chosen `beholdIds`), every step read back through `projectPublicState`,
// the view the client renders.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type * as literalProjections from "../gameProjections";
import { getCardByName } from "../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../cards/__tests__/setup.helper";
import { getPlayer, type GameState } from "../gre/state";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type MutationStub,
} from "./gameMutationHarness.fixture";

type GameModule = typeof import("../game");

let game: GameModule;
let projections: typeof literalProjections;

beforeAll(async () => {
    vi.resetModules();
    try {
        game = await import("../game");
        projections = await import("../gameProjections");
    } finally {
        vi.resetModules();
    }
}, 120_000);

const GAME = "game-1" as Id<"games">;
const ME = "u-p1";
const OPP = "u-p2";

const card = (name: string, instanceId: string, zone: "hand" | "library") =>
    makeInstance(getCardByName(name).id, {
        id: instanceId,
        controllerId: ME,
        ownerId: ME,
        zone,
    });

function board(): GameState {
    return makeState({
        players: [
            makePlayer(ME, {
                hand: [
                    card("Theorist's Sanctum", "sanctum", "hand"),
                    card("Jace, the Mind Sculptor", "sculptor", "hand"),
                    card("Jace, Wielder of Mysteries", "wielder", "hand"),
                ],
                library: [card("Island", "my-lib-0", "library")],
            }),
            makePlayer(OPP, {
                library: [card("Island", "opp-lib-0", "library")],
            }),
        ],
        activePlayerId: ME,
        priorityPlayerId: ME,
    });
}

async function call(
    harness: MutationStub,
    fn: unknown,
    args: Record<string, unknown>
): Promise<void> {
    await runMutation<Record<string, unknown>, unknown>(fn, harness.ctx, {
        gameId: GAME,
        ...args,
    });
}

describe("behold through the game mutations (CR 701.4a)", () => {
    it("plays Theorist's Sanctum, reveals the chosen Jace, enters untapped", async () => {
        const harness = makeMutationCtx("u", [gameStateSeed(board())]);
        await call(harness, game.playCard, {
            playerId: ME,
            cardInstanceId: "sanctum",
        });

        // The chooser's view: the behold offer, with the two Jace cards lit.
        const mine = projections.projectPublicState(harness.state(), 1, ME);
        const choice = mine.pendingChoices?.[0];
        expect(choice?.kind).toBe("land-entry-tapped");
        expect(choice?.cost).toEqual({
            behold: { filter: { subtypes: ["Jace"] }, count: 1 },
        });
        expect(choice?.zone).toBe("hand");
        expect(choice?.candidateIds).toEqual(["sculptor", "wielder"]);

        await call(harness, game.submitLandEntryChoice, {
            playerId: ME,
            accept: true,
            beholdIds: ["wielder"],
        });

        const state = harness.state();
        expect(
            getPlayer(state, ME).battlefield.find((c) => c.id === "sanctum")
                ?.isTapped
        ).toBe(false);
        // CR 701.20a — the opponent's view now shows the revealed Jace, and
        // only it.
        const theirs = projections.projectPublicState(state, 1, OPP);
        const myHandSeenByThem = theirs.players.find((p) => p.id === ME)!.hand;
        const shown = myHandSeenByThem
            .filter((c): c is NonNullable<typeof c> => c !== null)
            .map((c) => c.id);
        expect(shown).toEqual(["wielder"]);
    });

    it("refuses a pick that is not a Jace card in hand", async () => {
        const harness = makeMutationCtx("u", [gameStateSeed(board())]);
        await call(harness, game.playCard, {
            playerId: ME,
            cardInstanceId: "sanctum",
        });
        await expect(
            call(harness, game.submitLandEntryChoice, {
                playerId: ME,
                accept: true,
                beholdIds: ["my-lib-0"],
            })
        ).rejects.toThrow("Choose the card(s) to reveal to behold a Jace");
    });
});
