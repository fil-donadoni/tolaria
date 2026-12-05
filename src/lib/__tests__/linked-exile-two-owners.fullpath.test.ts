// Full-path integration for the linked exile copy pick spanning two owners
// (CR 607.2a, issue #11828): GRE → wire projection → client gate → game.ts.
//
//  1. GRE: Assimilation Aegis's linked pile holds a creature card of each
//     player; its attach trigger owes one pick spanning both exiles.
//  2. WIRE + CLIENT: the chooser's OWN pile owns the one grid, listing both
//     exiles, with both linked cards on the allow-list the server enforces.
//  3. game.ts: the REGISTERED `submitResolutionChoice` handler accepts the
//     card in the OPPONENT's exile and the host becomes its copy.

import { describe, expect, it } from "vitest";
import { submitResolutionChoice } from "@convex/game";
import { projectPublicState } from "@convex/gameProjections";
import type { Id } from "@convex/_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { presentedDefId } from "@convex/gre/copy";
import { compactState } from "@convex/gre/serialize";
import {
    SERRA,
    onBattlefield,
    twoOwnerLinkedExilePick,
} from "@convex/gre/__tests__/fixtures/linkedExileCopy.fixture";
import { exileChoiceCards, isExileChoiceActive } from "../exile-choice";

const GAME_ID = "game-1" as Id<"games">;

type SubmitArgs = {
    gameId: Id<"games">;
    playerId: string;
    stackItemId: string;
    step: number;
    choiceId: string;
    cardInstanceIds: string[];
};

describe("linked exile copy pick across two owners — GRE → wire → client → game.ts (CR 607.2a, issue #11828)", () => {
    it("one grid shows both exiles with both linked cards clickable, and the opponent's card is copied", async () => {
        const state = twoOwnerLinkedExilePick();

        // WIRE + CLIENT — the chooser's pile owns the grid, the opponent's
        // does not; its cards span both piles, both linked cards eligible.
        const view = projectPublicState(state, 1, "p1");
        const head = view.pendingChoices![0];
        const [mine, theirs] = view.players;
        expect(isExileChoiceActive(head, mine, "p1")).toBe(true);
        expect(isExileChoiceActive(head, theirs, "p1")).toBe(false);
        expect(
            exileChoiceCards(head, mine, view.players)
                .map((c) => c.id)
                .sort()
        ).toEqual(["angel", "exiled-lions"]);
        expect([...head.candidateIds!].sort()).toEqual([
            "angel",
            "exiled-lions",
        ]);

        // game.ts — the card in the OPPONENT's exile is a legal answer.
        // The row stores the COMPACT document, as `saveGameState` writes it:
        // the linked exile left a `lastKnownCopiable` entry, whose stored
        // shape a raw seed does not carry.
        const stub = makeMutationCtx("p1", [
            gameStateSeed(compactState(state) as unknown as typeof state),
        ]);
        await runMutation<SubmitArgs, void>(
            submitResolutionChoice as unknown as Handler<SubmitArgs, void>,
            stub.ctx,
            {
                gameId: GAME_ID,
                playerId: "p1",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ["angel"],
            }
        );
        expect(stub.state().pendingChoices ?? []).toHaveLength(0);
        expect(presentedDefId(onBattlefield(stub.state(), "bears"))).toBe(
            SERRA
        );
    });
});
