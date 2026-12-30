// Issue #15271 — the permanent a pending choice is about is lit on the board
// while the choice is open, and let go when it is answered. The prompt renders
// OUTSIDE the arrow-highlight provider, so the board surface mounts this
// component inside it: the test mounts it the same way.
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { ArrowHighlightProvider } from "~/hooks/ArrowHighlightProvider";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import { GameContext } from "~/hooks/useGameContext";
import type { PendingChoice } from "~/types/game";
import PendingChoiceSubjectHighlight from "../pending-choice-subject-highlight";

function Reader() {
    const group = useArrowHighlight()?.group;
    return <output data-testid="lit">{[...(group ?? [])].join(",")}</output>;
}

function tree(choices: Partial<PendingChoice>[]) {
    const value = {
        pendingChoices: choices,
    } as unknown as React.ContextType<typeof GameContext>;
    return (
        <GameContext value={value}>
            <ArrowHighlightProvider>
                <PendingChoiceSubjectHighlight />
                <Reader />
            </ArrowHighlightProvider>
        </GameContext>
    );
}

describe("PendingChoiceSubjectHighlight", () => {
    it("lights the instance asked about, then the next prompt's own", () => {
        const { getByTestId, rerender } = render(
            tree([{ subjectInstanceId: "bear-a" }])
        );
        expect(getByTestId("lit").textContent).toBe("bear-a");
        rerender(tree([{ subjectInstanceId: "bear-b" }]));
        expect(getByTestId("lit").textContent).toBe("bear-b");
    });

    it("lets go when the choice is answered", () => {
        const { getByTestId, rerender } = render(
            tree([{ subjectInstanceId: "bear-a" }])
        );
        rerender(tree([]));
        expect(getByTestId("lit").textContent).toBe("");
    });

    it("lights nothing for a choice with no subject", () => {
        const { getByTestId } = render(tree([{}]));
        expect(getByTestId("lit").textContent).toBe("");
    });
});
