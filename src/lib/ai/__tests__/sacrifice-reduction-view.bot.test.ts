// The live Bot answers a parked `sacrificeCostReduction` pick (CR 601.2f,
// CR 701.21a — issue #14046) with the permanents the search gives up: the
// candidates and their order travel on the wire, baked in at announcement.

import { beforeAll, describe, expect, it } from "vitest";
import {
    REDUCED,
    reductionBoard,
} from "@convex/__tests__/sacrificeCostReduction.fixture";
import { preloadDefinitions } from "@convex/cards/registry";
import { projectPublicState } from "@convex/gameProjections";
import { buildDelveExileChoice } from "@convex/gre/payWith";
import {
    castExileViewFor,
    chooseCastExileCost,
} from "@convex/gre/paymentPicks";
import { buildBotView } from "../bot-view";

beforeAll(() => preloadDefinitions([REDUCED]));

describe("the parked sacrifice pick (CR 601.2f)", () => {
    it("is answered with the cheapest forced permanents, as in the search", () => {
        const state = reductionBoard({
            lands: 4,
            extras: ["Craw Wurm", "Grizzly Bears", "Ornithopter"],
        });
        const me = state.players[0]!;
        const cost = { X: 5, B: 1 };
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: cost,
            tappedLandIds: [],
            exileFromGraveyardChoice: buildDelveExileChoice(
                me,
                me.hand[0]!,
                cost,
                "spell",
                2
            ),
        };
        const live = buildBotView(
            projectPublicState(state, 1, "p1"),
            "p1"
        ).castExileChoice;
        expect(live).toEqual(
            castExileViewFor(me, state.pendingCast.exileFromGraveyardChoice)
        );
        expect(chooseCastExileCost(live!)).toEqual(["x2", "x1"]);
    });
});
