// N skips / declines the open prompt (issue #10458): one shared hook, the
// board hotkeys' acceptance rules, only the topmost prompt answers.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { useSkipHotkey } from "../useSkipHotkey";

afterEach(cleanup);

function Skipper({ onSkip }: { onSkip: (() => void) | null }) {
    useSkipHotkey(onSkip);
    return <input data-testid="field" />;
}

describe("useSkipHotkey", () => {
    it("runs the handler on N, in either case", () => {
        const onSkip = vi.fn();
        render(<Skipper onSkip={onSkip} />);
        fireEvent.keyDown(window, { key: "n" });
        fireEvent.keyDown(window, { key: "N" });
        expect(onSkip).toHaveBeenCalledTimes(2);
    });

    it("does nothing when no prompt offers a skip", () => {
        const { rerender } = render(<Skipper onSkip={null} />);
        // The event is not claimed either: the keystroke stays the page's.
        const claimed = !fireEvent.keyDown(window, { key: "n" });
        expect(claimed).toBe(false);
        const onSkip = vi.fn();
        rerender(<Skipper onSkip={onSkip} />);
        fireEvent.keyDown(window, { key: "n" });
        rerender(<Skipper onSkip={null} />);
        fireEvent.keyDown(window, { key: "n" });
        expect(onSkip).toHaveBeenCalledTimes(1);
    });

    it("ignores N typed into a text field", () => {
        const onSkip = vi.fn();
        const { getByTestId } = render(<Skipper onSkip={onSkip} />);
        fireEvent.keyDown(getByTestId("field"), { key: "n" });
        expect(onSkip).not.toHaveBeenCalled();
    });

    it("ignores key repeat and modified N", () => {
        const onSkip = vi.fn();
        render(<Skipper onSkip={onSkip} />);
        fireEvent.keyDown(window, { key: "n", repeat: true });
        fireEvent.keyDown(window, { key: "n", metaKey: true });
        fireEvent.keyDown(window, { key: "n", ctrlKey: true });
        fireEvent.keyDown(window, { key: "n", altKey: true });
        expect(onSkip).not.toHaveBeenCalled();
    });

    it("answers with the topmost (latest) prompt only, then the next one", () => {
        const under = vi.fn();
        const over = vi.fn();
        render(<Skipper onSkip={under} />);
        const top = render(<Skipper onSkip={over} />);
        fireEvent.keyDown(window, { key: "n" });
        expect(over).toHaveBeenCalledTimes(1);
        expect(under).not.toHaveBeenCalled();
        top.unmount();
        fireEvent.keyDown(window, { key: "n" });
        expect(under).toHaveBeenCalledTimes(1);
    });

    it("runs the latest handler without re-registering", () => {
        const first = vi.fn();
        const second = vi.fn();
        const { rerender } = render(<Skipper onSkip={first} />);
        rerender(<Skipper onSkip={second} />);
        fireEvent.keyDown(window, { key: "n" });
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });
});
