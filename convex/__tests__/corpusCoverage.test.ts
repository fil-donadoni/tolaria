// The Corpus page's admin list (issue #15240): the query is the boundary, not
// the hidden section — a non-admin gets an error, never a row.
import { describe, expect, it } from "vitest";
import {
    makeMutationCtx,
    runMutation,
    type Row,
} from "./gameMutationHarness.fixture";
import { listBotGaps } from "../corpusCoverage";
import committed from "../../data/corpus-bot-gaps.json";

const ADMIN: Row = {
    _id: "u-admin",
    __table: "users",
    nickname: "Ada",
    isAdmin: true,
};
const PLAIN: Row = { _id: "u-plain", __table: "users", nickname: "Plain" };

const read = (user: Row, id: string | null) =>
    runMutation<unknown, unknown[]>(
        listBotGaps,
        makeMutationCtx(id as string, [user]).ctx,
        {}
    );

describe("listBotGaps", () => {
    it("serves an admin the generated list", async () => {
        expect(await read(ADMIN, "u-admin")).toEqual(committed);
    });

    it("refuses a logged-in user who is no admin", async () => {
        await expect(read(PLAIN, "u-plain")).rejects.toThrow(
            "Forbidden: admin only"
        );
    });
});
