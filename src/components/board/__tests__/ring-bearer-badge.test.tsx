// CR 701.54 — the Ring-bearer is marked on the board, read off the wire.
//
// The card the badge reads is the one `projectPublicState` produces from a
// real GRE state, designated through the real `completeRingTemptation`
// writer and ended by the real control-change path (CR 701.54a).
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import type { CardInstance } from "~/types/game";
import { projectPublicState } from "@convex/gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { applyControlChange, type GameState } from "@convex/gre/state";
import { completeRingTemptation } from "@convex/gre/ring";
import RingBearerBadge from "../ring-bearer-badge";

afterEach(cleanup);

// Grizzly Bears, through the registry seam (ADR 0114).
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bear",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

function projectedBear(state: GameState): CardInstance {
    const bear = projectPublicState(state, 1, "p2")
        .players.flatMap((p) => p.battlefield)
        .find((c) => c.id === "bear");
    return bear as unknown as CardInstance;
}

describe("RingBearerBadge (CR 701.54)", () => {
    it("marks the Ring-bearer, for the opponent too", () => {
        const state = board();
        completeRingTemptation(state, "p1", "bear");
        const { container } = render(
            <RingBearerBadge card={projectedBear(state)} />
        );
        const badge = container.querySelector('[data-ring-bearer="true"]');
        expect(badge).not.toBeNull();
        expect(badge!.textContent).toBe("Ring-bearer");
    });

    it("shows nothing on a creature that is no Ring-bearer", () => {
        const { container } = render(
            <RingBearerBadge card={projectedBear(board())} />
        );
        expect(container.querySelector("[data-ring-bearer]")).toBeNull();
    });

    it("shows nothing once another player gains control of it (CR 701.54a)", () => {
        const state = board();
        completeRingTemptation(state, "p1", "bear");
        applyControlChange(state, "bear", "p2", "thief");
        const { container } = render(
            <RingBearerBadge card={projectedBear(state)} />
        );
        expect(container.querySelector("[data-ring-bearer]")).toBeNull();
    });
});
