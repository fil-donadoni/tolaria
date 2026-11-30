// #1689 (CR 305.9 / 116.2a) — a land sitting in exile under a CAST-ONLY
// grant (Ice Cauldron, Robber of the Rich, Ragavan) must expose NO action:
// `castableFromExileBy` alone never authorizes playing a land (a land is
// never cast). Only a grant whose Oracle text explicitly says "play"
// (`castableFromExileIncludesLand`, Headliner Scarlett / Expressive
// Iteration / Dauthi Voidwalker) makes the land a legal play source.
//
// SURFACE test per `.claude/rules/gre-development.md` § Frontend wiring
// analysis: both real GameStates are pushed through `projectPublicState` —
// the exact wire shape `<ExileCastButton>` reads — so a dropped
// `castableFromExileIncludesLand` field would show up here. A hand-built
// `CardInstance` would mask that class of bug and does not count.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";

const MOUNTAIN = "eace2c85-976c-425e-9800-5a6ccbd91b56"; // Mountain (real Land def)

const playCard = vi.fn();
const announceCast = vi.fn();
vi.mock("convex/react", () => ({
    useMutation: (ref: { _name: string }) =>
        ref._name === "playCard" ? playCard : announceCast,
}));
vi.mock("@convex/_generated/api", () => ({
    api: {
        game: {
            playCard: { _name: "playCard" },
            announceCast: { _name: "announceCast" },
        },
    },
}));

import ExileCastButton from "../exile-cast-button";

const noopBuffer: PendingChoiceBuffer = {
    buffer: [],
    toggle: () => {},
    clear: () => {},
    submit: () => Promise.resolve(),
    isPending: false,
    lastError: null,
    reportError: () => {},
    dismissError: () => {},
};

/** Builds a real GameState with ONE exiled Mountain carrying the given grant
 *  shape, projects it for the controller ("p1"), and returns the slim exile
 *  card exactly as the board would receive it. */
function projectedExiledLand(includesLand: boolean | undefined) {
    const exiled = makeInstance(MOUNTAIN, {
        id: "exiled-mountain",
        controllerId: "p1",
        ownerId: "p1",
        zone: "exile",
        knownTo: ["p1"],
        castableFromExileBy: "p1",
        ...(includesLand !== undefined
            ? { castableFromExileIncludesLand: includesLand }
            : {}),
    });
    const state = makeState({
        players: [makePlayer("p1", { exile: [exiled] }), makePlayer("p2")],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        turn: 1,
    });
    const projected = projectPublicState(state, 1, "p1");
    return projected.players[0].exile.find((c) => c.id === "exiled-mountain")!;
}

function renderButton(card: ReturnType<typeof projectedExiledLand>) {
    const value = {
        gameId: "game-id" as never,
        playerId: "p1",
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers: [] as Player[],
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={value}>
            <PendingChoiceBufferContext value={noopBuffer}>
                <ExileCastButton card={card as never} />
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

describe("ExileCastButton land gate (issue #1689, CR 305.9)", () => {
    beforeEach(() => {
        playCard.mockClear();
        announceCast.mockClear();
        cleanup();
    });

    it("renders NOTHING for a land under a cast-only grant (Ice Cauldron / Robber / Ragavan shape)", () => {
        const card = projectedExiledLand(undefined);
        expect(card.castableFromExileIncludesLand).toBeUndefined();
        const { container } = renderButton(card);
        expect(screen.queryByRole("button")).toBeNull();
        expect(container.textContent).toBe("");
    });

    it("still renders the Play affordance for a land-inclusive grant (Headliner Scarlett / Elkin Bottle shape)", () => {
        const card = projectedExiledLand(true);
        expect(card.castableFromExileIncludesLand).toBe(true);
        renderButton(card);
        expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    });
});

// CR 305.2 / 307.1 (issue #3280) — a CROSS-PLAYER land-inclusive grant (Dauthi
// Voidwalker's opponent-exile land) is the one shape where the zone owner and
// the caster differ. `getLegalActions`' land branch read the ZONE OWNER's land
// drop for the drop gate, so a caster who had already played their land still
// got `"play"` projected and an ENABLED CTA — whose click threw
// `Illegal action "play" on "Mountain". Legal actions: none` from
// `assertLegalAction`, which asks the same function with the caster as
// `player`. Full path: real GameState → `projectPublicState` → the rendered
// button's disabled state.
describe("ExileCastButton under a CROSS-PLAYER land grant (issue #3280)", () => {
    beforeEach(() => {
        playCard.mockClear();
        announceCast.mockClear();
        cleanup();
    });

    /** The Mountain sits in p2's exile under p1's land-inclusive grant. p1 is
     *  the active player in POSTCOMBAT_MAIN with an empty stack and priority;
     *  p2 (the zone owner) has played no land this turn. */
    function projectedCrossPlayerLand(casterLandsPlayed: number) {
        const exiled = makeInstance(MOUNTAIN, {
            id: "exiled-mountain",
            controllerId: "p1",
            ownerId: "p2",
            zone: "exile",
            knownTo: ["p1", "p2"],
            castableFromExileBy: "p1",
            castableFromExileIncludesLand: true,
        });
        const state = makeState({
            players: [
                makePlayer("p1", { landsPlayedThisTurn: casterLandsPlayed }),
                makePlayer("p2", { exile: [exiled], landsPlayedThisTurn: 0 }),
            ],
            phase: "POSTCOMBAT_MAIN",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            turn: 1,
        });
        const projected = projectPublicState(state, 1, "p1");
        return projected.players[1].exile.find(
            (c) => c.id === "exiled-mountain"
        )!;
    }

    it('projects no "play" and disables the CTA once the CASTER has spent their land drop', () => {
        const card = projectedCrossPlayerLand(1);
        expect(card.legalActions ?? []).not.toContain("play");
        renderButton(card);
        const button = screen.getByRole("button", { name: "Play" });
        expect(button.hasAttribute("disabled")).toBe(true);
    });

    it("keeps the CTA enabled while the caster still has their land drop", () => {
        const card = projectedCrossPlayerLand(0);
        expect(card.legalActions ?? []).toContain("play");
        renderButton(card);
        const button = screen.getByRole("button", { name: "Play" });
        expect(button.hasAttribute("disabled")).toBe(false);
    });
});

// CR 607.2b / 305.1 (issue #10576) — "you may PLAY cards exiled with
// Valgavoth": a land linked to a permanent whose permission says "play" is a
// play source for that permanent's controller, with no grant stamped on the
// card at all. Full path: real GameState → `projectPublicState` → the button.
describe("ExileCastButton under a linked-exile play permission (issue #10576)", () => {
    beforeEach(() => {
        playCard.mockClear();
        announceCast.mockClear();
        cleanup();
    });

    function projectedLinkedLand(active: string) {
        const exiled = makeInstance(MOUNTAIN, {
            id: "exiled-mountain",
            controllerId: "p2",
            ownerId: "p2",
            zone: "exile",
            exiledBySourceId: "valgavoth",
        });
        const valgavoth = makeInstance("7740ff55-67bb-409e-90f7-2c2c8b8c770a", {
            id: "valgavoth",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [valgavoth] }),
                makePlayer("p2", { exile: [exiled] }),
            ],
            activePlayerId: active,
            priorityPlayerId: "p1",
            turn: 1,
        });
        const projected = projectPublicState(state, 1, "p1");
        return projected.players[1].exile.find(
            (c) => c.id === "exiled-mountain"
        )!;
    }

    it("renders an enabled Play on the holder's turn", () => {
        const card = projectedLinkedLand("p1");
        expect(card.linkedExilePlayBy).toBe("p1");
        renderButton(card);
        const button = screen.getByRole("button", { name: "Play" });
        expect(button.hasAttribute("disabled")).toBe(false);
    });

    it('renders a disabled Play on the opponent\'s turn ("during your turn")', () => {
        const card = projectedLinkedLand("p2");
        expect(card.legalActions ?? []).not.toContain("play");
        renderButton(card);
        const button = screen.getByRole("button", { name: "Play" });
        expect(button.hasAttribute("disabled")).toBe(true);
    });
});
