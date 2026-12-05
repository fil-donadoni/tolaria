/**
 * Feedback Events (PRD #11621 § A, issue #11643): an Equipment attaching, an
 * Aura attaching (CR 701.3a) and an "until this leaves the battlefield" exile
 * with its return (CR 610.3 / 603.7a) are declared by the engine through the
 * real choke points, and cross the wire as public ids only.
 */
import { describe, expect, it } from "vitest";
import {
    attachOnBattlefield,
    exileWithAttachments,
    flushPendingEvents,
    returnExiledForSource,
} from "../state";
import type { FeedbackEvent, GameState } from "../state";
import { sealFeedbackEvents } from "../feedbackEvents";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { projectPublicState } from "../../gameProjections";

const BEARS = getCardByName("Grizzly Bears").id;

function sealed(state: GameState): FeedbackEvent[] | undefined {
    flushPendingEvents(state);
    sealFeedbackEvents(state);
    return state.feedbackEvents;
}

function board(subtypes: string[], attachmentId: string): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bear",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    makeInstance(BEARS, {
                        id: attachmentId,
                        controllerId: "p1",
                        ownerId: "p1",
                        subtypes,
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

describe("Feedback Events — attaching (CR 701.3a)", () => {
    it("an Equipment attaching declares `equipped`", () => {
        const state = board(["Equipment"], "sword");
        attachOnBattlefield(state, state.players[0].battlefield[1]!, "bear");
        expect(sealed(state)).toEqual([
            {
                kind: "equipped",
                attachmentId: "sword",
                host: { type: "permanent", id: "bear" },
            },
        ]);
    });

    it("an Aura attaching declares `aura-attached`", () => {
        const state = board(["Aura"], "aura");
        attachOnBattlefield(state, state.players[0].battlefield[1]!, "bear");
        expect(sealed(state)).toEqual([
            {
                kind: "aura-attached",
                attachmentId: "aura",
                host: { type: "permanent", id: "bear" },
            },
        ]);
    });

    it("attaching to the host it is already on declares nothing (CR 701.3b)", () => {
        const state = board(["Equipment"], "sword");
        const sword = state.players[0].battlefield[1]!;
        attachOnBattlefield(state, sword, "bear");
        sealed(state);
        attachOnBattlefield(state, sword, "bear");
        expect(sealed(state)).toBeUndefined();
    });

    it("crosses the wire to the opponent unchanged", () => {
        const state = board(["Equipment"], "sword");
        attachOnBattlefield(state, state.players[0].battlefield[1]!, "bear");
        sealed(state);
        const view = projectPublicState(state, 1, "p2");
        expect(view.feedbackEvents).toEqual([
            {
                kind: "equipped",
                attachmentId: "sword",
                host: { type: "permanent", id: "bear" },
            },
        ]);
    });
});

describe("Feedback Events — linked exile (CR 610.3, 603.7a)", () => {
    it("the exile is declared with its source, the departure follows; the return names the same host", () => {
        const state = board([], "source");
        exileWithAttachments(state, "bear", {
            sourceId: "source",
            returnTapped: false,
            includeAttachments: false,
        });
        expect(sealed(state)).toEqual([
            {
                kind: "linked-exile",
                phase: "exiled",
                sourceId: "source",
                hostId: "bear",
                ownerId: "p1",
            },
            expect.objectContaining({
                kind: "left-battlefield",
                permanentId: "bear",
                to: "exile",
                cause: "exiled",
            }),
        ]);
        returnExiledForSource(state, "source");
        expect(sealed(state)).toEqual([
            {
                kind: "linked-exile",
                phase: "returned",
                sourceId: "source",
                hostId: "bear",
                ownerId: "p1",
            },
        ]);
    });

    it("crosses the wire to the opponent with the phase and ids", () => {
        const state = board([], "source");
        exileWithAttachments(state, "bear", {
            sourceId: "source",
            returnTapped: false,
            includeAttachments: false,
        });
        sealed(state);
        returnExiledForSource(state, "source");
        sealed(state);
        expect(projectPublicState(state, 1, "p2").feedbackEvents).toEqual([
            {
                kind: "linked-exile",
                phase: "returned",
                sourceId: "source",
                hostId: "bear",
                ownerId: "p1",
            },
        ]);
    });

    it("a return the entry replaces declares nothing (CR 614, Containment Priest)", () => {
        const state = board([], "source");
        state.players[1].battlefield.push(
            makeInstance(getCardByName("Containment Priest").id, {
                id: "priest",
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        exileWithAttachments(state, "bear", {
            sourceId: "source",
            returnTapped: false,
            includeAttachments: false,
        });
        sealed(state);
        returnExiledForSource(state, "source");
        expect(state.players[0].exile.map((c) => c.id)).toContain("bear");
        expect(sealed(state)).toBeUndefined();
    });

    it("nothing is declared when the exile did not happen (CR 610.3a)", () => {
        const state = board([], "source");
        exileWithAttachments(state, "missing", {
            sourceId: "source",
            returnTapped: false,
        });
        expect(sealed(state)).toBeUndefined();
    });
});
