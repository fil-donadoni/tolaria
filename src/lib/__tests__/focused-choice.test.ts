// Which choices take the Focused Choice container, and what it is titled
// (PRD issue #11621 § B, issue #11648).
import { describe, expect, it } from "vitest";
import type { PendingChoice, PendingTarget } from "~/types/game";
import {
    focusedChoiceHeading,
    isBoardLookOnly,
    isFocusedChoice,
} from "../focused-choice";

const choice = (over: Partial<PendingChoice>) =>
    ({
        stackItemId: "s1",
        step: 0,
        choiceId: "c1",
        playerId: "me",
        kind: "order-top",
        count: 1,
        prompt: "Choose",
        ...over,
    }) as PendingChoice;

describe("isFocusedChoice", () => {
    it.each<[Partial<PendingChoice>, boolean]>([
        [{ kind: "order-top" }, true],
        [{ kind: "reorder-library" }, true],
        [{ kind: "graveyard-order" }, true],
        [{ kind: "look-distribute", destination: "library-bottom" }, true],
        [{ kind: "choose-hand-card", putOnTop: true }, true],
        // Looked-at or searched cards, answered on a grid inside the container
        // (issue #11650).
        [{ kind: "look-distribute", destination: "graveyard" }, true],
        [{ kind: "look-distribute", randomizeRest: true }, true],
        [{ kind: "search-library", zone: "library" }, true],
        [{ kind: "draw-look-keep", zone: "library" }, true],
        [{ kind: "choose-library-card", zone: "library" }, true],
        [{ kind: "choose-outside-game-card" }, true],
        [{ kind: "reveal-hand", zone: "hand", zoneOwnerId: "opp" }, true],
        [{ kind: "choose-graveyard-card", zone: "graveyard" }, true],
        [{ kind: "choose-exile-card", zone: "exile" }, true],
        [{ kind: "may-pay", zone: "graveyard" }, true],
        // Another player's hand is picked from the container; your own hand
        // is picked on the board.
        [{ kind: "choose-hand-card", zone: "hand", zoneOwnerId: "opp" }, true],
        [{ kind: "discard-hand", zone: "hand", zoneOwnerId: "opp" }, true],
        [{ kind: "choose-hand-card", zone: "hand", zoneOwnerId: "me" }, false],
        // Answered on the board itself.
        [{ kind: "choose-hand-card" }, false],
        [{ kind: "may-pay", zone: "battlefield" }, false],
        [{ kind: "choose-permanents" }, false],
        [{ kind: "may-pay" }, false],
    ])("%o → %s", (over, expected) => {
        expect(isFocusedChoice(choice(over))).toBe(expected);
    });
});

describe("isBoardLookOnly", () => {
    it("holds for the chooser of the head choice and nobody else", () => {
        const mine = choice({});
        const view = (...pendingChoices: PendingChoice[]) => ({
            pendingChoices,
        });
        expect(isBoardLookOnly(view(mine), "me")).toBe(true);
        expect(isBoardLookOnly(view(mine), "opp")).toBe(false);
        expect(
            isBoardLookOnly(view(choice({ kind: "may-pay" }), mine), "me")
        ).toBe(false);
        expect(isBoardLookOnly({}, "me")).toBe(false);
    });

    it("holds for the chooser of a graveyard target, not of a board one", () => {
        const pendingTarget: PendingTarget = {
            playerId: "me",
            cardInstanceId: "src",
            targetType: "card",
            zone: "graveyard",
            count: 1,
            selected: [],
        };
        expect(isBoardLookOnly({ pendingTarget }, "me")).toBe(true);
        expect(isBoardLookOnly({ pendingTarget }, "opp")).toBe(false);
        expect(
            isBoardLookOnly(
                { pendingTarget: { ...pendingTarget, zone: "battlefield" } },
                "me"
            )
        ).toBe(false);
    });
});

describe("focusedChoiceHeading", () => {
    it("splits a prompt that names its action", () => {
        expect(
            focusedChoiceHeading("Scry — drag cards to keep on top.", "Arrange")
        ).toEqual({ title: "Scry", subtitle: "Drag cards to keep on top." });
    });

    it("keeps any other prompt whole under the fallback title", () => {
        const prompt = "Put these cards back on top of your library.";
        expect(focusedChoiceHeading(prompt, "Arrange the cards")).toEqual({
            title: "Arrange the cards",
            subtitle: prompt,
        });
    });
});
