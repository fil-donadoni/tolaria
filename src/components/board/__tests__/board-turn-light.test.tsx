// Turn light (PRD #11670, issue #11673): the lit half follows the projected
// active player for both seats, is inert, and switches on the `--motion-light`
// token (1ms under reduced motion) — never a hard-coded duration.
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import BoardTurnLight from "../board-turn-light";
import { turnLightSide } from "~/lib/board-chrome-v4";

afterEach(cleanup);

function opacityOf(c: HTMLElement, half: "viewer" | "opponent") {
    return (c.querySelector(`[data-turn-light-half="${half}"]`) as HTMLElement)
        .style.opacity;
}

describe("turn light", () => {
    it("lights the viewer's half on the viewer's turn", () => {
        const { container } = render(
            <BoardTurnLight activePlayerId="a" viewerId="a" />
        );
        expect(opacityOf(container, "viewer")).toBe("1");
        expect(opacityOf(container, "opponent")).toBe("0");
    });

    it("lights the opponent's half on their turn", () => {
        const { container } = render(
            <BoardTurnLight activePlayerId="b" viewerId="a" />
        );
        expect(opacityOf(container, "viewer")).toBe("0");
        expect(opacityOf(container, "opponent")).toBe("1");
    });

    it("lights neither half without an active player", () => {
        expect(turnLightSide("", "a")).toBeNull();
    });

    it("is inert and transitions on the motion token", () => {
        const { container } = render(
            <BoardTurnLight activePlayerId="a" viewerId="a" />
        );
        const root = container.firstElementChild as HTMLElement;
        expect(root.className).toContain("pointer-events-none");
        const half = root.querySelector(
            "[data-turn-light-half]"
        ) as HTMLElement;
        expect(half.style.transition).toContain("var(--motion-light)");
    });
});
