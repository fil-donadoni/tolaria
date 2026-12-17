// The opening-hand scene (CR 103.5, issue #11682): bottoming happens inside
// it, and with motion off it closes at once.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import type {
    CardInstance,
    MulliganState,
    PendingChoice,
    Player,
} from "~/types/game";
import {
    PendingChoiceBufferContext,
    toggleId,
} from "~/hooks/usePendingChoiceBuffer";
import {
    resetMotionPreferenceForTests,
    setMotionPreference,
} from "~/lib/motion-allowed";

vi.mock("convex/react", () => ({
    useMutation: () => vi.fn(),
    useQuery: () => undefined,
}));

vi.mock("~/components/cards/card-image", () => ({
    default: ({ card }: { card: { id: string } }) => <span>{card.id}</span>,
}));

import OpeningHandScene from "../opening-hand-scene";

afterEach(() => {
    cleanup();
    resetMotionPreferenceForTests();
});

const submit = vi.fn(() => Promise.resolve());

const HAND = ["a", "b", "c"].map((id) => ({ id }) as CardInstance);

const PLAYERS = ["me", "opp"].map(
    (id) =>
        ({ id, name: id, hand: id === "me" ? HAND : [] }) as unknown as Player
);

const BOTTOMING: MulliganState = {
    mulligansTaken: [1, 0],
    declarations: [null, null],
    locked: [true, true],
    declaringPlayerId: "",
    bottoming: true,
};

const CHOICE = {
    kind: "mulligan-bottom",
    playerId: "me",
    count: 1,
    prompt: "Put 1 card on the bottom of your library",
} as PendingChoice;

function Harness({ mulligan }: { mulligan: MulliganState | undefined }) {
    const [buffer, setBuffer] = useState<string[]>([]);
    return (
        <PendingChoiceBufferContext
            value={{
                buffer,
                toggle: (id) => setBuffer((b) => toggleId(b, id)),
                clear: () => setBuffer([]),
                submit,
                isPending: false,
                lastError: null,
                reportError: () => {},
                dismissError: () => {},
            }}
        >
            <OpeningHandScene
                gameId={"g1" as Id<"games">}
                viewerId="me"
                mulligan={mulligan}
                allPlayers={PLAYERS}
                pendingChoices={[CHOICE]}
                gameOver={false}
            />
        </PendingChoiceBufferContext>
    );
}

describe("OpeningHandScene (CR 103.5)", () => {
    it("bottoms the picked card inside the scene, never more than owed", () => {
        render(<Harness mulligan={BOTTOMING} />);
        const done = () =>
            screen.getByRole("button", { name: /Put on bottom/ });
        expect((done() as HTMLButtonElement).disabled).toBe(true);

        fireEvent.click(screen.getByText("a"));
        fireEvent.click(screen.getByText("b"));
        expect(screen.getByText("1 of 1")).toBeTruthy();
        expect((done() as HTMLButtonElement).disabled).toBe(false);

        fireEvent.click(done());
        expect(submit).toHaveBeenCalledOnce();
    });

    it("deals down only the kept cards, not the bottomed one", () => {
        const { rerender } = render(<Harness mulligan={BOTTOMING} />);
        fireEvent.click(screen.getByText("a"));
        rerender(<Harness mulligan={undefined} />);
        expect(screen.queryByText("a")).toBeNull();
        expect(screen.queryByText("b")).not.toBeNull();
    });

    it("is closed during the opening-hand action window (CR 103.6)", () => {
        render(
            <Harness
                mulligan={{
                    ...BOTTOMING,
                    openingHand: { actorPosition: 0, queued: [] },
                }}
            />
        );
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("leaves the document at once when motion is off", () => {
        setMotionPreference("reduced");
        const { container, rerender } = render(
            <Harness mulligan={BOTTOMING} />
        );
        rerender(<Harness mulligan={undefined} />);
        expect(container.childElementCount).toBe(0);
    });
});
