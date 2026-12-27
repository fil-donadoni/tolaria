// CR 720.3b — a SOLVED Case is marked on the board, and CR 702.169d — the
// client offers its "Solved" ability only then. Both are read off the wire
// `projectPublicState` produces from a real GRE state.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { CardInstance } from "~/types/game";
import {
    buildTriggerStateView,
    getStackAbilities,
    hasManaAbility,
} from "~/lib/card-utils";
import {
    CASE_DRAW_ID,
    CASE_ID,
} from "@convex/cards/__tests__/caseSections.helper";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import { becomeSolvedOnCard } from "@convex/gre/state";
import SolvedBadge from "../solved-badge";

afterEach(cleanup);

function projected(solved: boolean, viewer: "p1" | "p2"): CardInstance {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(CASE_ID, {
                        id: "case",
                        controllerId: "p1",
                        ownerId: "p1",
                        staticSeq: 1,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
    if (solved) becomeSolvedOnCard(state, state.players[0].battlefield[0]!);
    return projectPublicState(state, 1, viewer).players[0]
        .battlefield[0] as unknown as CardInstance;
}

describe("SolvedBadge (CR 720.3b)", () => {
    it("marks a solved Case, for the opponent too", () => {
        const { container } = render(
            <SolvedBadge card={projected(true, "p2")} />
        );
        expect(container.querySelector('[data-solved="true"]')).not.toBeNull();
        expect(container.textContent).toContain("Solved");
    });

    it("shows nothing on an unsolved Case", () => {
        const { container } = render(
            <SolvedBadge card={projected(false, "p2")} />
        );
        expect(container.querySelector("[data-solved]")).toBeNull();
    });
});

describe("the Solved ability on the client (CR 702.169d)", () => {
    it("is offered only while the Case is solved, a mana ability included", () => {
        for (const solved of [false, true]) {
            const card = projected(solved, "p1");
            const view = buildTriggerStateView(
                [
                    {
                        id: "p1",
                        life: 20,
                        hand: [],
                        battlefield: [card],
                        graveyard: [],
                    },
                    {
                        id: "p2",
                        life: 20,
                        hand: [],
                        battlefield: [],
                        graveyard: [],
                    },
                ],
                "p1"
            );
            const offered = getStackAbilities(
                card,
                "PRECOMBAT_MAIN",
                true,
                view,
                20
            ).map((a) => a.id);
            expect(offered.includes(CASE_DRAW_ID)).toBe(solved);
            expect(hasManaAbility(card, view)).toBe(solved);
        }
    });
});
