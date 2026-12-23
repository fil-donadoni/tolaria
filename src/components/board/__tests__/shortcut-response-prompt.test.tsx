import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const respond = vi.fn().mockResolvedValue(undefined);
vi.mock("convex/react", () => ({ useMutation: () => respond }));
vi.mock("@convex/_generated/api", () => ({
    api: { game: { respondToShortcut: "respondToShortcut" } },
}));
vi.mock("~/hooks/useGameContext", () => ({
    useGameContext: () => ({
        allPlayers: [{ id: "p1", name: "Ana" }],
    }),
}));

import ShortcutResponsePrompt from "../shortcut-response-prompt";

const choice = {
    kind: "shortcut-response",
    choiceId: "c",
    playerId: "p2",
    shortcut: {
        proposerId: "p1",
        steps: [],
        repetitions: 3,
        loopKind: "lethal",
    },
} as never;

const mount = () =>
    render(
        <ShortcutResponsePrompt
            choice={choice}
            playerId="p2"
            gameId={"g" as never}
        />
    );

beforeEach(() => respond.mockClear());

describe("shortcut response prompt (CR 733.2b)", () => {
    it("shows the certified count and accepts with no deviation", () => {
        mount();
        expect(
            screen.getByText(/Ana proposes repeating the loop ×3/)
        ).toBeTruthy();
        fireEvent.click(screen.getByText("Accept"));
        expect(respond).toHaveBeenCalledWith({
            gameId: "g",
            playerId: "p2",
            deviateAt: undefined,
        });
    });

    it("deviating collects the repetition, capped at N", () => {
        mount();
        fireEvent.click(screen.getByText("Deviate…"));
        for (let i = 0; i < 5; i++)
            fireEvent.click(screen.getByLabelText("Later repetition"));
        fireEvent.click(screen.getByText("Deviate at 3"));
        expect(respond).toHaveBeenCalledWith({
            gameId: "g",
            playerId: "p2",
            deviateAt: 3,
        });
    });
});
