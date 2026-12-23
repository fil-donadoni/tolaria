// "Target monocolored permanent" (Vanishing Verse, CR 105.2a): the offered set
// (`getLegalTargets`), the board's highlight over the wire projection
// (`matchesPermanentTargetFilters`) and the accepted pick
// (`applyOneTargetSelection`) agree on how many colours a permanent has.
import { describe, it, expect } from "vitest";
import {
    matchesPermanentTargetFilters,
    matchesPlayerTargetFilters,
} from "../card-utils";
import type { CardInstance, PendingTarget, Player } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import {
    getLegalTargets,
    pendingTargetFiltersFromRequirement,
    pendingTargetingSource,
} from "@convex/gre/rules";
import type { GameState } from "@convex/gre/state";
import { applyOneTargetSelection } from "@convex/game";

const VERSE = getCardByName("Vanishing Verse");
const requirement = VERSE.targetRequirement!;

/** p1 is casting Vanishing Verse at p2's board: one permanent per colour count. */
function board(): GameState {
    const theirs = (name: string, id: string) =>
        makeInstance(getCardByName(name).id, {
            id,
            controllerId: "p2",
            ownerId: "p2",
        });
    return makeState({
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(VERSE.id, {
                        id: "verse",
                        controllerId: "p1",
                        ownerId: "p1",
                        zone: "hand",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    theirs("Grizzly Bears", "mono"),
                    theirs("Watchwolf", "gold"),
                    theirs("Ornithopter", "colorless"),
                    theirs("Plains", "land"),
                ],
            }),
        ],
        pendingTarget: {
            playerId: "p1",
            cardInstanceId: "verse",
            targetType: requirement.type,
            // Open-ended so a pick does not finalize into the commit path.
            count: { min: 1, max: 3 },
            kind: "cast",
            selected: [],
            ...pendingTargetFiltersFromRequirement(requirement, undefined),
        },
    });
}

const IDS = ["mono", "gold", "colorless", "land"];

describe("Vanishing Verse — monocolored target, GRE → game.ts → wire → UI (CR 105.2a)", () => {
    it("offers, highlights and accepts exactly the one-coloured permanent", () => {
        const state = board();
        const offered = getLegalTargets(
            state,
            requirement,
            pendingTargetingSource(state, "verse", "cast"),
            "p1",
            undefined,
            [],
            undefined
        ).map((t) => t.id);

        const projected = projectPublicState(state, 1, "p1");
        const players = projected.players as unknown as Player[];
        const pending = projected.pendingTarget as unknown as PendingTarget;
        const highlighted = players
            .flatMap((p) => p.battlefield)
            .filter((card) =>
                matchesPermanentTargetFilters(
                    card as unknown as CardInstance,
                    pending,
                    players,
                    "p1",
                    undefined
                )
            )
            .map((card) => card.id);

        const accepted = IDS.filter((targetId) => {
            const fresh = board();
            try {
                applyOneTargetSelection(fresh, "p1", {
                    targetType: "permanent",
                    targetId,
                });
            } catch {
                return false;
            }
            return true;
        });

        expect(offered).toEqual(["mono"]);
        expect(highlighted).toEqual(["mono"]);
        expect(accepted).toEqual(["mono"]);
    });

    it("never a player, who has no colour", () => {
        const state = board();
        const anyTarget = { ...requirement, type: "any" as const };
        state.pendingTarget!.targetType = "any";
        expect(
            getLegalTargets(
                state,
                anyTarget,
                pendingTargetingSource(state, "verse", "cast"),
                "p1",
                undefined,
                [],
                undefined
            ).filter((t) => t.type === "player")
        ).toEqual([]);
        const projected = projectPublicState(state, 1, "p1");
        const players = projected.players as unknown as Player[];
        expect(
            matchesPlayerTargetFilters(
                players[1]!,
                projected.pendingTarget as unknown as PendingTarget,
                "p1",
                players
            )
        ).toBe(false);
        expect(() =>
            applyOneTargetSelection(state, "p1", {
                targetType: "player",
                targetId: "p2",
            })
        ).toThrow("no color");
    });
});
