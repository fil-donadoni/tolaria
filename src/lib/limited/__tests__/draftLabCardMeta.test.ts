// The Draft Lab's card lookup (issue #14752): a pack can hold a reprint, whose
// Print ID is not in the registry. Unresolved, it would be every Bot's last
// pick, in the Lab and in the Draft Table Audit.
import { describe, expect, it } from "vitest";
import { getBoosterConfig } from "@convex/limited/registry";
import { draftLabGetCardEvalMeta } from "../draftLabCardMeta";

describe("draftLabGetCardEvalMeta", () => {
    it("resolves a sheet's reprints to the card they print", () => {
        const prints = Object.entries(getBoosterConfig("blb")!.printCardIds!);
        expect(prints.length).toBeGreaterThan(0);
        for (const [printId, cardId] of prints) {
            expect(draftLabGetCardEvalMeta(printId)?.cardId).toBe(cardId);
        }
    });

    it("yields null for an id nothing knows", () => {
        expect(draftLabGetCardEvalMeta("not-a-card")).toBeNull();
    });
});
