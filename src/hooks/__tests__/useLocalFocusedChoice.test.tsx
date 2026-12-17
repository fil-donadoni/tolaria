// A Focused Choice that is not a Pending Choice (a cast-flow picker, a confirm)
// collapses like one: the controller pod carries its way back (PRD issue
// #11621 § B, issue #11651).
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useLocalFocusedChoice } from "../useLocalFocusedChoice";
import {
    MinimizedChoiceContext,
    useMinimizedChoiceState,
} from "../useMinimizedChoice";

function Choice({ label }: { label: string }) {
    const { collapsed, collapse } = useLocalFocusedChoice(label);
    return (
        <button type="button" onClick={collapse}>
            {collapsed ? "collapsed" : "open"}
        </button>
    );
}

function Host({ children }: { children: React.ReactNode }) {
    const local = useMinimizedChoiceState(undefined);
    return (
        <MinimizedChoiceContext value={local}>
            <output data-testid="way-back">
                {local.localCollapse?.label ?? "none"}
            </output>
            <button
                type="button"
                onClick={() => local.localCollapse?.restore()}
            >
                back
            </button>
            {children}
        </MinimizedChoiceContext>
    );
}

describe("useLocalFocusedChoice", () => {
    it("registers the way back while collapsed and clears it on restore", () => {
        render(
            <Host>
                <Choice label="Convoke" />
            </Host>
        );
        expect(screen.getByTestId("way-back").textContent).toBe("none");
        fireEvent.click(screen.getByText("open"));
        expect(screen.getByText("collapsed")).toBeTruthy();
        expect(screen.getByTestId("way-back").textContent).toBe("Convoke");
        fireEvent.click(screen.getByText("back"));
        expect(screen.getByText("open")).toBeTruthy();
        expect(screen.getByTestId("way-back").textContent).toBe("none");
    });

    it("clears the way back when the choice unmounts while collapsed", () => {
        const { rerender } = render(
            <Host>
                <Choice label="Convoke" />
            </Host>
        );
        fireEvent.click(screen.getByText("open"));
        rerender(<Host>{null}</Host>);
        expect(screen.getByTestId("way-back").textContent).toBe("none");
    });

    it("toggles on C", () => {
        render(
            <Host>
                <Choice label="Convoke" />
            </Host>
        );
        act(() => {
            fireEvent.keyDown(window, { key: "c" });
        });
        expect(screen.getByText("collapsed")).toBeTruthy();
        act(() => {
            fireEvent.keyDown(window, { key: "c" });
        });
        expect(screen.getByText("open")).toBeTruthy();
    });

    it("still works with no board around it", () => {
        render(<Choice label="Convoke" />);
        fireEvent.click(screen.getByText("open"));
        expect(screen.getByText("collapsed")).toBeTruthy();
    });
});
