// The Bot's pool for a linked exile pick spanning two owners (CR 607.2a,
// issue #11828): Assimilation Aegis's pile holds a creature card of each
// player, so the live Bot view and the self-play lister must both offer the
// card in the OPPONENT's exile beside the one in the Bot's own — the scope the
// submit validator admits (`choiceSpansAllExiles`). A pool read from one
// owner's exile would never offer the other card.

import { describe, expect, it } from "vitest";
import { projectPublicState } from "@convex/gameProjections";
import { refreshExpectedInput } from "@convex/gre/expectedInput";
import { twoOwnerLinkedExilePick } from "@convex/gre/__tests__/fixtures/linkedExileCopy.fixture";
import { buildBotView } from "../bot-view";
import { listCandidates } from "../selfplay/playGame";

const BOT = "p1";

describe("linked exile pick across two owners — the Bot's pool (CR 607.2a, issue #11828)", () => {
    it("the live Bot view offers both linked cards", () => {
        const state = twoOwnerLinkedExilePick();
        refreshExpectedInput(state);
        const view = buildBotView(projectPublicState(state, 1, BOT), BOT);
        expect(view.owedInput?.kind).toBe("choice");
        expect(view.owedChoice!.candidates.map((c) => c.id).sort()).toEqual([
            "angel",
            "exiled-lions",
        ]);
    });

    it("the self-play lister agrees with the live pool", () => {
        const state = twoOwnerLinkedExilePick();
        const ids = listCandidates(state, state.pendingChoices![0]!)
            .map((c) => c.id)
            .sort();
        expect(ids).toEqual(["angel", "exiled-lions"]);
    });
});
