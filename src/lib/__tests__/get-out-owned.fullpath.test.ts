// Get Out, mode 2 (CR 108.3, issue #14372): the client lights only the
// permanents the caster owns, read off the projected state.

import { describe, expect, it } from "vitest";
import { getDefinition } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import type { PendingTarget } from "~/types/game";
import { matchesPermanentTargetFilters } from "../card-utils";

const GET_OUT = "5d9471c8-2db9-4ce3-a1e5-42b85134cb8e";
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

describe("Get Out — the client highlight (CR 108.3)", () => {
    it("lights what you own, whoever controls it", () => {
        const creature = (id: string, ownerId: string, controllerId: string) =>
            makeInstance(BEARS, { id, ownerId, controllerId });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        creature("mine", "p1", "p1"),
                        creature("borrowed", "p2", "p1"),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [creature("stolen", "p1", "p2")],
                }),
            ],
        });
        const view = projectPublicState(state, 1, "p1");
        const requirement =
            getDefinition(GET_OUT).modes![1]!.targetRequirement!;
        const pending = {
            playerId: "p1",
            targetType: requirement.type,
            count: requirement.count,
            owner: requirement.owner,
            selected: [],
        } as unknown as PendingTarget;

        const lit = view.players
            .flatMap((p) => p.battlefield)
            .filter((card) =>
                matchesPermanentTargetFilters(
                    card,
                    pending,
                    view.players,
                    "p1",
                    undefined
                )
            )
            .map((c) => c.id);

        expect(lit.sort()).toEqual(["mine", "stolen"]);
    });
});
