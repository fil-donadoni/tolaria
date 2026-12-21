import { describe, expect, it } from "vitest";
import type { JudgeRuling } from "@convex/verdictResolutions";
import { guidelineMaterial } from "../verdict-review-model";

let nextId = 0;

/** One ruling on its own Verdict, `createdAt` ordering the list. */
function ruling(
    kind: JudgeRuling["ruling"],
    createdAt: number,
    extra: Partial<JudgeRuling> = {}
): JudgeRuling {
    nextId += 1;
    return {
        _id: `r${nextId}` as JudgeRuling["_id"],
        verdictId: `v${nextId}`,
        ruling: kind,
        modelMove: "Pass priority",
        modelReasoning: "Jace locks the board",
        model: "claude-opus-5-5",
        promptVersion: "judge-2",
        author: "Owner",
        createdAt,
        ...extra,
    };
}

describe("guidelineMaterial", () => {
    it("lists a noted model and both ruling beside the owner ones, each labelled with its kind", () => {
        const owner = ruling("owner", 1);
        const model = ruling("model", 2, {
            note: "Standing still loses to the lock",
            correctedVerdictId: "corrected-1",
        });
        const both = ruling("both", 3, { note: "Either line wins" });
        expect(
            guidelineMaterial([owner, model, both]).map((r) => [
                r.verdictId,
                r.kind,
            ])
        ).toEqual([
            [both.verdictId, "Both stand"],
            [model.verdictId, "The model was right"],
            [owner.verdictId, "I was right"],
        ]);
    });

    it("leaves out a model or both ruling with no note", () => {
        const owner = ruling("owner", 1);
        const model = ruling("model", 2);
        const both = ruling("both", 3, { note: "   " });
        expect(
            guidelineMaterial([owner, model, both]).map((r) => r.verdictId)
        ).toEqual([owner.verdictId]);
    });

    it("reads only the standing ruling of a Verdict ruled twice", () => {
        const first = ruling("owner", 1, { note: "held" });
        const later = ruling("model", 2, { verdictId: first.verdictId });
        expect(guidelineMaterial([first, later])).toEqual([]);
    });
});
