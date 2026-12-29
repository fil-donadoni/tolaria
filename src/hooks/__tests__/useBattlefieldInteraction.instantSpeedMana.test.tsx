// "Activate only as an instant." on a mana ability (CR 602.5e), on the board:
// offered while its controller has priority, dead while a cost is being paid.
// The server refuses the payment (`convex/__tests__/instantSpeedManaAbility.test.ts`);
// a click it refuses must not be offered either (ADR 0068).
//
// Asserted through the real `projectPublicState` and the real hook.

import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../convex/cards/__tests__/setup.helper";
import { getCardByName, preloadDefinitions } from "../../../convex/cards";
import type { CardDefinition } from "../../../convex/cards/types";
import {
    compiledLionsEyeDiamond,
    compiledRhysticCave,
} from "../../../convex/oracle/__tests__/compiledDefinition.fixture";
import { projectPublicState } from "../../../convex/gameProjections";
import type { GameState } from "../../../convex/gre/state";

vi.mock("convex/react", () => ({
    useMutation: () => vi.fn(() => Promise.resolve()),
    useQuery: () => undefined,
}));

vi.mock("~/hooks/usePendingChoiceBuffer", () => ({
    usePendingChoiceBuffer: () => ({
        buffer: [],
        toggle: vi.fn(),
        clear: vi.fn(),
        submit: vi.fn(),
        isPending: false,
        lastError: null,
        reportError: vi.fn(),
        dismissError: vi.fn(),
    }),
}));

import { useBattlefieldInteraction } from "../useBattlefieldInteraction";

afterEach(cleanup);

type Ctx = NonNullable<React.ContextType<typeof GameContext>>;

const CASTING: Partial<GameState> = {
    pendingCast: {
        playerId: "p1",
        cardInstanceId: "spell",
        manaCost: { X: 2 },
        tappedLandIds: [],
    },
};
const ASKED: Partial<GameState> = {
    pendingChoices: [
        {
            stackItemId: "other",
            step: 0,
            choiceId: "$paid",
            playerId: "p1",
            kind: "may-pay",
            count: 1,
            prompt: "Pay {1}?",
            cost: { mana: { X: 1 } },
        },
    ],
};

/** What the board lets p1 do with `card` in `window`: click it, or pick an
 *  entry of its menu. */
function offered(card: CardDefinition, window: Partial<GameState>): boolean {
    preloadDefinitions([card]);
    const own = (defId: string, id: string, zone: "battlefield" | "hand") =>
        makeInstance(defId, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
            zone,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [own(card.id, "source", "battlefield")],
                hand: [own(getCardByName("Grizzly Bears").id, "spell", "hand")],
            }),
            makePlayer("p2"),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        ...window,
    });
    state.phase = "PRECOMBAT_MAIN";
    const wire = projectPublicState(state, 1, "p1");
    const players = wire.players as unknown as Player[];
    const ctx = {
        gameId: "game-id",
        playerId: "p1",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: players,
        pendingCast: wire.pendingCast,
        pendingChoices: wire.pendingChoices,
        showAllCards: false,
        debugAllActions: false,
    } as unknown as Ctx;
    const { result } = renderHook(
        () => useBattlefieldInteraction(players[0]!),
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <GameContext value={ctx}>{children}</GameContext>
            ),
        }
    );
    const source = players[0]!.battlefield[0]!;
    return (
        result.current.canInteract(source) ||
        result.current.getActivatable(source).length > 0
    );
}

describe("a mana ability activated only as an instant, on the board (CR 602.5e)", () => {
    it.each([
        ["Lion's Eye Diamond", compiledLionsEyeDiamond()],
        ["Rhystic Cave", compiledRhysticCave()],
    ])("%s is offered with priority, and in no payment", (_name, card) => {
        expect(offered(card, {})).toBe(true);
        expect(offered(card, CASTING)).toBe(false);
        expect(offered(card, ASKED)).toBe(false);
    });

    it("an unrestricted source stays payable in the same windows (CR 605.3a)", () => {
        expect(offered(getCardByName("City of Brass"), CASTING)).toBe(true);
        expect(offered(getCardByName("City of Brass"), ASKED)).toBe(true);
    });
});
