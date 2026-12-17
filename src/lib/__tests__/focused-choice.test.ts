// Which choices take the Focused Choice container, and what it is titled
// (PRD issue #11621 § B, issue #11648).
import { describe, expect, it } from "vitest";
import type { PendingChoice } from "~/types/game";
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
        // Answered through the buffer, on a grid or on the board itself.
        [{ kind: "look-distribute", destination: "graveyard" }, false],
        [{ kind: "look-distribute", randomizeRest: true }, false],
        [{ kind: "choose-hand-card" }, false],
        [{ kind: "choose-permanents" }, false],
        [{ kind: "may-pay" }, false],
    ])("%o → %s", (over, expected) => {
        expect(isFocusedChoice(choice(over))).toBe(expected);
    });
});

describe("isBoardLookOnly", () => {
    it("holds for the chooser of the head choice and nobody else", () => {
        const mine = choice({});
        expect(isBoardLookOnly([mine], "me")).toBe(true);
        expect(isBoardLookOnly([mine], "opp")).toBe(false);
        expect(isBoardLookOnly([choice({ kind: "may-pay" }), mine], "me")).toBe(
            false
        );
        expect(isBoardLookOnly(undefined, "me")).toBe(false);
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
