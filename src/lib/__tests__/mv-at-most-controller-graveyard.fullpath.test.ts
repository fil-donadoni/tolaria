// Client highlight of Drown in the Loch's targets (CR 202.3 — "target spell /
// creature with mana value less than or equal to the number of cards in its
// controller's graveyard"): the REAL mode requirements, lowered by the engine
// and carried through the wire projection, feed the client's permanent and
// stack-target matchers. A `mvAtMostControllerGraveyardSize` dropped by the
// lowering or the projection — or a graveyard the projection no longer
// carries — shows up as a wrong highlight.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../convex/cards/__tests__/setup.helper";
import { getDefinition } from "../../../convex/cards";
import { pendingTargetFiltersFromRequirement } from "../../../convex/gre/rules";
import { projectPublicState } from "../../../convex/gameProjections";
import type { GameState, PendingTarget } from "../../../convex/gre/state";
import type { TargetRequirement } from "../../../convex/cards/types";
import {
    matchesPermanentTargetFilters,
    matchesSpellPendingTarget,
} from "../card-utils";

const DROWN_IN_THE_LOCH = "8bf5df5b-164d-4ec2-a5e6-bbaea152e271";
const GRIZZLY_BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // mana value 2

function modeRequirement(modeId: string): TargetRequirement {
    return getDefinition(DROWN_IN_THE_LOCH).modes!.find((m) => m.id === modeId)!
        .targetRequirement!;
}

function graveyard(owner: string, n: number) {
    return Array.from({ length: n }, (_, i) =>
        makeInstance(GRIZZLY_BEARS, {
            id: `${owner}-gy-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone: "graveyard",
        })
    );
}

/** Each player controls a Grizzly Bears (mana value 2) and has a Grizzly
 *  Bears spell on the stack. p2's graveyard holds 2 cards (its objects fit);
 *  p1's — the caster of Drown in the Loch — holds 1 (its objects do not). */
function board(req: TargetRequirement): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [
                    makeInstance(DROWN_IN_THE_LOCH, {
                        id: "loch",
                        controllerId: "p1",
                        zone: "hand",
                    }),
                ],
                battlefield: [
                    makeInstance(GRIZZLY_BEARS, {
                        id: "mine",
                        controllerId: "p1",
                    }),
                ],
                graveyard: graveyard("p1", 1),
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(GRIZZLY_BEARS, {
                        id: "theirs",
                        controllerId: "p2",
                    }),
                ],
                graveyard: graveyard("p2", 2),
            }),
        ],
    });
    pushSpell(state, GRIZZLY_BEARS, "p2").id = "their-spell";
    pushSpell(state, GRIZZLY_BEARS, "p1").id = "my-spell";
    state.pendingTarget = {
        playerId: "p1",
        cardInstanceId: "loch",
        targetType: req.type,
        count: 1,
        selected: [],
        ...pendingTargetFiltersFromRequirement(req, undefined),
    } as PendingTarget;
    return state;
}

describe("Drown in the Loch — client highlight against the target's controller's graveyard (CR 202.3)", () => {
    it("destroy mode: lights the creature whose controller's graveyard covers its mana value", () => {
        const projected = projectPublicState(
            board(modeRequirement("destroy")),
            1,
            "p1"
        );
        const pending = projected.pendingTarget as PendingTarget;
        const matches = (id: string) => {
            const card = projected.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === id)!;
            return matchesPermanentTargetFilters(
                card,
                pending,
                projected.players,
                projected.activePlayerId,
                undefined
            );
        };
        expect(matches("theirs")).toBe(true);
        expect(matches("mine")).toBe(false);
    });

    it("counter mode: lights the spell whose caster's graveyard covers its mana value", () => {
        const projected = projectPublicState(
            board(modeRequirement("counter")),
            1,
            "p1"
        );
        const pending = projected.pendingTarget as PendingTarget;
        const matches = (id: string) =>
            matchesSpellPendingTarget(
                projected.stack.find((s) => s.id === id)!,
                pending,
                {
                    playerId: "p1",
                    activePlayerId: projected.activePlayerId,
                    players: projected.players,
                }
            );
        expect(matches("their-spell")).toBe(true);
        expect(matches("my-spell")).toBe(false);
    });
});
