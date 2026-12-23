// CR 716.3d — an Adventured Card round-trips through the scenario spec.
//
// The live position is produced by the ENGINE: Brazen Borrower is cast as its
// Adventure (Petty Theft) and resolves, so what sits in exile carries exactly
// the permission `finalizeSpellResolution` writes. Lowered as the one-turn
// `castableFromExile` grant it lost "it can't be cast as an Adventure this
// way", and the verdict quiz refused with `different-decision`.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { adventureCastOptionFor } from "../adventure";
import { applyCastModeCharacteristics } from "../castMode";
import { castOptionAlternativeCosts } from "../castPermissions";
import { NO_BOARD_LAYER_VIEW } from "../layers";
import { getLegalActions } from "../rules";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { resolveTopOfStack } from "../state";
import type { CardInstanceState, GameState, StackItem } from "../state";

const BORROWER = getCardByName("Brazen Borrower").id;
const ISLAND = getCardByName("Island").id;
const HILL_GIANT = getCardByName("Hill Giant").id;

/** p1 casts Petty Theft on p2's Hill Giant with four Islands out, and it
 *  resolves: Brazen Borrower is an Adventured Card in p1's exile. */
function adventuredPosition(): GameState {
    const state = makeState({
        turn: 6,
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(BORROWER, {
                        id: "borrower",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: Array.from({ length: 4 }, (_, i) =>
                    makeInstance(ISLAND, {
                        id: `island${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(HILL_GIANT, {
                        id: "giant",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    const player = state.players[0];
    const [card] = player.hand.splice(0, 1);
    const item: StackItem = {
        ...card,
        zone: "stack",
        castById: "p1",
        targets: [{ type: "permanent", id: "giant" }],
    };
    applyCastModeCharacteristics(
        NO_BOARD_LAYER_VIEW,
        item,
        adventureCastOptionFor(card)!.id
    );
    state.stack.push(item);
    resolveTopOfStack(state);
    return state;
}

function offersAdventure(state: GameState, card: CardInstanceState): boolean {
    return castOptionAlternativeCosts(
        state,
        state.players[0],
        card,
        "exile"
    ).some((option) => option.id.startsWith("adventure:"));
}

describe("an Adventured Card round-trips through the scenario spec (CR 716.3d)", () => {
    it("is lowered as `adventured`, not as the one-turn `castableFromExile` grant", () => {
        const live = adventuredPosition();
        expect(live.players[0].exile[0].castFromExileNotAsAdventure).toBe(true);

        const { spec, dropped } = specFromState(live, { mySeatId: "p1" });

        const borrower = spec.cards.find((c) => c.name === "Brazen Borrower");
        expect(borrower).toMatchObject({ zone: "exile", adventured: true });
        expect(borrower?.castableFromExile).toBeUndefined();
        expect(dropped.join("\n")).not.toContain("castFromExileNotAsAdventure");
    });

    it("rebuilds the open-ended permission that withholds the Adventure", () => {
        const live = adventuredPosition();
        const { spec } = specFromState(live, { mySeatId: "p1" });

        const rebuilt = buildStateFromScenario(makeState({ turn: 6 }), spec);

        const me = rebuilt.players[0];
        const exiled = me.exile.find(
            (c) => (c.card as { id: string }).id === BORROWER
        )!;
        expect(exiled.castableFromExileBy).toBe(me.id);
        // "For as long as that card remains exiled" — no turn bound.
        expect(exiled.castableFromExileUntilTurn).toBeUndefined();
        expect(exiled.castFromExileNotAsAdventure).toBe(true);
        // The decision the live position offered: the creature, never Petty
        // Theft.
        expect(getLegalActions(rebuilt, me, exiled)).toContain("cast");
        expect(offersAdventure(rebuilt, exiled)).toBe(false);
        expect(offersAdventure(live, live.players[0].exile[0])).toBe(false);
    });

    it("wins over a `castableFromExile` set beside it", () => {
        const spec: ScenarioSpec = {
            cards: [
                {
                    name: "Brazen Borrower",
                    owner: "me",
                    zone: "exile",
                    castableFromExile: true,
                    castableFromExileIncludesLand: true,
                    adventured: true,
                },
            ],
        };
        const exiled = buildStateFromScenario(makeState({ turn: 6 }), spec)
            .players[0].exile[0];
        expect(exiled.castableFromExileUntilTurn).toBeUndefined();
        expect(exiled.castableFromExileIncludesLand).toBeUndefined();
        expect(exiled.castFromExileNotAsAdventure).toBe(true);
    });

    it("keeps the restriction when the grant is another player's", () => {
        const live = adventuredPosition();
        live.players[0].exile[0].castableFromExileBy = "p2";

        const { spec, notCaptured } = specFromState(live, { mySeatId: "p1" });

        const borrower = spec.cards.find((c) => c.name === "Brazen Borrower");
        expect(borrower?.adventured).toBeUndefined();
        expect(borrower?.castPermission).toEqual({
            castableFromExileBy: "opp",
            castFromExileNotAsAdventure: true,
        });
        expect(notCaptured).toEqual([]);
    });
});
