// CR 601.3c — the conditional-flash surcharge on a cast from a NON-hand zone:
// what is offered, what the wire tells the client, and what `announceCast`
// charges must be one price.
//
// An additional cost applies to an alternative cost too (CR 118.9d), so every
// mechanism that keeps the card's own timing owes it off-window. A madness or
// rebound cast happens inside its own trigger's window whatever the turn, so
// the permission buys nothing there and nothing is owed.
import { describe, expect, it } from "vitest";
import {
    withTemporaryDefinition,
    withTemporaryDefinitionAsync,
} from "../../cards/registry";
import { announceCast } from "../../game";
import { projectPublicState } from "../../gameProjections";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "../../__tests__/gameMutationHarness.fixture";
import type { Id } from "../../_generated/dataModel";
import { getLegalActions } from "../rules";
import {
    MECHANISMS,
    nonHandBoard,
    riderIn,
    variantOf,
} from "./flashSurchargeNonHand.helper";

type AnnounceArgs = {
    gameId: Id<"games">;
    playerId: string;
    cardInstanceId: string;
};

describe.each(MECHANISMS)("surcharge via $name (CR 601.3c)", (m) => {
    const total = m.base + m.surcharge;
    const offers = (lands: number, ownWindow = false) =>
        withTemporaryDefinition(variantOf(m), () => {
            const state = nonHandBoard(m, lands, ownWindow);
            return getLegalActions(
                state,
                state.players[0],
                riderIn(state, m)
            ).includes("cast");
        });

    it("offers the off-window cast exactly when the owed total is payable", () => {
        expect(offers(total)).toBe(true);
        if (total > 0) expect(offers(total - 1)).toBe(false);
    });

    it("tells the client about the surcharge exactly when it is owed", () => {
        withTemporaryDefinition(variantOf(m), () => {
            const wire = projectPublicState(nonHandBoard(m, total), 1, "p1");
            const zone = wire.players[0][m.zone];
            const card = zone.find((c) => c?.id === "rider")!;
            expect(card.legalActions).toContain("cast");
            expect(card.flashSurchargeRequired).toBe(
                m.surcharge > 0 ? true : undefined
            );
        });
    });

    it("charges the same total at announcement", async () => {
        await withTemporaryDefinitionAsync(variantOf(m), async () => {
            const state = nonHandBoard(m, total);
            const harness = makeMutationCtx("p1", [gameStateSeed(state)]);
            await runMutation<AnnounceArgs, void>(
                announceCast as unknown as Handler<AnnounceArgs, void>,
                harness.ctx,
                {
                    gameId: "game-1" as Id<"games">,
                    playerId: "p1",
                    cardInstanceId: "rider",
                }
            );
            const owed = Object.values(
                harness.state().pendingCast?.manaCost ?? {}
            ).reduce((sum, n) => sum + n, 0);
            expect(owed).toBe(total);
        });
    });
});

describe("inside the caster's own sorcery window (CR 307.1)", () => {
    it.each(MECHANISMS.filter((m) => m.surcharge > 0))(
        "$name owes no surcharge",
        (m) => {
            withTemporaryDefinition(variantOf(m), () => {
                const state = nonHandBoard(m, m.base, true);
                const wire = projectPublicState(state, 1, "p1");
                const zone = wire.players[0][m.zone];
                const card = zone.find((c) => c?.id === "rider")!;
                expect(card.legalActions).toContain("cast");
                expect(card.flashSurchargeRequired).toBeUndefined();
            });
        }
    );
});
