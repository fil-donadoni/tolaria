// The position query's gate (issue #14913): the post-game review is open to
// testers, so the query admits whoever may submit a Verdict (`assertIsTester`),
// admins included, and refuses everyone else.
import { describe, expect, it } from "vitest";
import {
    makeMutationCtx,
    runMutation,
    type Row,
} from "./gameMutationHarness.fixture";
import { positionView } from "../verdictPositionView";
import type { ScenarioSpec } from "../debugScenarioSpec";

const user = (id: string, extra: Row = {}): Row => ({
    _id: id,
    __table: "users",
    nickname: id,
    ...extra,
});
const USERS = [
    user("u-plain"),
    user("u-tester", { isTester: true }),
    user("u-admin", { isAdmin: true }),
];
const ARGS = {
    spec: {
        cards: [{ name: "Mountain", owner: "me", zone: "hand" }],
        phase: "PRECOMBAT_MAIN",
        turn: 3,
    } as ScenarioSpec,
    seat: "me" as const,
};

describe("verdictPositionView.positionView gate (issue #14913)", () => {
    it("builds the board for a tester who is not an admin", async () => {
        const { ctx } = makeMutationCtx("u-tester", USERS);
        const view = await runMutation(positionView as never, ctx, ARGS);
        expect((view as { ok: boolean }).ok).toBe(true);
    });
    it("builds it for an admin", async () => {
        const { ctx } = makeMutationCtx("u-admin", USERS);
        const view = await runMutation(positionView as never, ctx, ARGS);
        expect((view as { ok: boolean }).ok).toBe(true);
    });
    it.each([["u-plain"], [null]])("refuses %s", async (id) => {
        const { ctx } = makeMutationCtx(id, USERS);
        await expect(
            runMutation(positionView as never, ctx, ARGS)
        ).rejects.toThrow("Forbidden: tester only");
    });
});
