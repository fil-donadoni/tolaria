// Issue #15271 — a may-pay prompt about a battlefield permanent lights that
// permanent on the board while it is open, and lets go when it closes.
import { describe, it, expect } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { ArrowHighlightProvider } from "~/hooks/ArrowHighlightProvider";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import { usePendingChoiceHighlight } from "~/hooks/usePendingChoiceHighlight";

function Probe({ subject }: { subject: string | undefined }) {
    usePendingChoiceHighlight(subject);
    return null;
}

function Reader() {
    const group = useArrowHighlight()?.group;
    return <output data-testid="lit">{[...(group ?? [])].join(",")}</output>;
}

function Harness({ initial }: { initial: string | undefined }) {
    const [subject, setSubject] = useState(initial);
    return (
        <ArrowHighlightProvider>
            <Probe subject={subject} />
            <Reader />
            <button onClick={() => setSubject(undefined)}>close</button>
            <button onClick={() => setSubject("bear-b")}>next</button>
        </ArrowHighlightProvider>
    );
}

describe("usePendingChoiceHighlight", () => {
    it("lights only the instance asked about, then the next prompt's own", async () => {
        const { getByTestId, getByText } = render(<Harness initial="bear-a" />);
        expect(getByTestId("lit").textContent).toBe("bear-a");
        fireEvent.click(getByText("next"));
        await waitFor(() =>
            expect(getByTestId("lit").textContent).toBe("bear-b")
        );
    });

    it("lets go when the prompt closes", async () => {
        const { getByTestId, getByText } = render(<Harness initial="bear-a" />);
        fireEvent.click(getByText("close"));
        await waitFor(() => expect(getByTestId("lit").textContent).toBe(""));
    });

    it("lights nothing for a prompt with no subject", () => {
        const { getByTestId } = render(<Harness initial={undefined} />);
        expect(getByTestId("lit").textContent).toBe("");
    });
});
