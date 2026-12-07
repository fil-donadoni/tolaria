// Issue #11968 — a "{T}, Sacrifice this permanent: Add …" alternative appended
// behind a plain `{T}` mana option (CR 605.3a / 601.2g). Tinder Farm: "{T}: Add
// {G}." and "{T}, Sacrifice this land: Add {R}{W}." The automatic option list
// used to drop the alternative, so a cast only it pays was invisible to the
// castability census AND to `planManaPayment`, and the Bot never enumerated it.
// The planner admits it on a last pass, only once no plan without it pays: the
// sacrifice is immediate and irreversible.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves, planManaPayment } from "../moves";
import { getLegalActions } from "../rules";
import { applyTapPlanInSearch } from "../searchTapPlan";
import type { CardInstanceState, GameState } from "../state";

const TINDER_FARM = getCardByName("Tinder Farm").id;
const FOREST = getCardByName("Forest").id;
const BOBCAT = getCardByName("Penumbra Bobcat").id;
const CLOAK = getCardByName("Armadillo Cloak").id; // {1}{G}{W} Aura
const BOLT = getCardByName("Lightning Bolt").id; // {R}

function permanent(defId: string, id: string): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "battlefield",
        isTapped: false,
        isSummoningSick: false,
    });
}

function position(
    battlefield: CardInstanceState[],
    handDefId: string
): GameState {
    const hand = [
        makeInstance(handDefId, {
            id: "spell",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        }),
    ];
    const player = makePlayer("p1", { hand, battlefield });
    return {
        ...makeState({ players: [player, makePlayer("p2")] }),
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        stack: [],
    };
}

describe("a sacrifice mana alternative behind a plain {T} option (CR 605.3a, issue #11968)", () => {
    it("the planner sacrifices Tinder Farm for the {W} no plain tap makes", () => {
        const state = position(
            [
                permanent(TINDER_FARM, "farm"),
                permanent(FOREST, "f1"),
                permanent(FOREST, "f2"),
                permanent(BOBCAT, "cat"),
            ],
            CLOAK
        );
        const plan = planManaPayment(state, state.players[0], {
            X: 1,
            G: 1,
            W: 1,
        });
        // ONE Forest: the farm's {R}{W} pays the {W} and the generic pip.
        expect(plan).toEqual([
            { cardInstanceId: "farm", manaChoiceIndex: 1 },
            { cardInstanceId: "f1" },
        ]);
    });

    it("the planner keeps Tinder Farm when the plain taps already pay", () => {
        const state = position(
            [permanent(TINDER_FARM, "farm"), permanent(FOREST, "f1")],
            CLOAK
        );
        const plan = planManaPayment(state, state.players[0], { X: 1, G: 1 });
        expect(plan).not.toBeNull();
        // Index-free = the primary {G} option; any index names the sacrifice.
        expect(plan!.every((tap) => tap.manaChoiceIndex === undefined)).toBe(
            true
        );
    });

    it("the census and the Bot both offer a cast only the sacrifice pays", () => {
        const state = position(
            [permanent(TINDER_FARM, "farm"), permanent(FOREST, "f1")],
            BOLT
        );
        const player = state.players[0];
        expect(getLegalActions(state, player, player.hand[0])).toContain(
            "cast"
        );
        expect(
            enumerateMoves(state, "p1").some(
                (m) => m.kind === "cast-spell" && m.cardInstanceId === "spell"
            )
        ).toBe(true);
    });

    it("the search's tap model puts the sacrificed land in the graveyard", () => {
        const state = position(
            [permanent(TINDER_FARM, "farm"), permanent(FOREST, "f1")],
            BOLT
        );
        applyTapPlanInSearch(state, "p1", [
            { cardInstanceId: "farm", manaChoiceIndex: 1 },
        ]);
        const player = state.players[0];
        expect(player.battlefield.some((c) => c.id === "farm")).toBe(false);
        expect(player.graveyard.some((c) => c.id === "farm")).toBe(true);
    });
});
