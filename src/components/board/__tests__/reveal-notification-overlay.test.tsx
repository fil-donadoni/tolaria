// Frontend wiring for the transient look/reveal popup (CR 400.2 look /
// CR 701.20 reveal, `SpellContext.notifyReveal`, ADR 0026). The projection
// filters `pendingReveals` to the viewer's audience, so the overlay shows every
// entry it receives — each id once (dismiss on click or after a timeout). This
// is the client surface that was missing: Urza's Bauble / Mishra's Bauble
// enqueued a reveal that no component rendered.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import { GameContext } from "~/hooks/useGameContext";
import type { RevealNotification } from "~/types/game";
import type { ViewportMode } from "~/hooks/useViewportMode";

// Render the card as a testable stub (jsdom can't load the real srcset image).
vi.mock("~/components/cards/card-image", () => ({
    __esModule: true,
    default: ({ card }: { card: { id: string } }) => (
        <div data-testid="reveal-card" data-card-id={card.id} />
    ),
}));

const viewportHolder = vi.hoisted(() => ({ mode: "desktop" as ViewportMode }));
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => viewportHolder.mode,
}));

import RevealNotificationOverlay, {
    REVEAL_NOTIFICATION_MS,
} from "~/components/board/reveal-notification-overlay";

afterEach(cleanup);
beforeEach(() => {
    vi.useRealTimers();
    viewportHolder.mode = "desktop";
});

const LOOK: RevealNotification = {
    id: "bauble:0:0",
    audience: ["p1"],
    source: "urzas-bauble",
    kind: "look",
    cards: [{ instanceId: "p2-secret", cardId: "card-lightning-bolt" }],
};

function renderOverlay(
    pendingReveals?: RevealNotification[],
    pendingChoices?: { playerId: string }[]
) {
    const ctx = {
        gameId: "game-id",
        playerId: "p1",
        allPlayers: [],
        showAllCards: false,
        debugAllActions: false,
        pendingReveals,
        pendingChoices,
    } as unknown as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={ctx}>
            <RevealNotificationOverlay />
        </GameContext>
    );
}

describe("RevealNotificationOverlay (private look / public reveal popup)", () => {
    it("shows the looked card face-up with a look heading", () => {
        const { getByText, getByTestId } = renderOverlay([LOOK]);
        expect(getByText("You look at this card")).toBeTruthy();
        expect(getByTestId("reveal-card").getAttribute("data-card-id")).toBe(
            "card-lightning-bolt"
        );
    });

    // CR 701.23b (issue #3425) — the fail-to-find notice is the one entry with
    // an EMPTY `cards`: a library search that found nothing has nothing to
    // show, and the whole message is the outcome. Rendering it through the
    // reveal path would print "Revealed card" over an empty row.
    it("renders a fail-to-find notice with no cards and its own heading", () => {
        const { getByText, queryByTestId } = renderOverlay([
            {
                id: "grove:0:$picked:fail-to-find",
                audience: ["p1", "p2"],
                source: "sterling-grove",
                kind: "fail-to-find",
                cards: [],
            },
        ]);
        expect(getByText("No card found")).toBeTruthy();
        expect(
            getByText("A library search ended without finding a card.")
        ).toBeTruthy();
        expect(queryByTestId("reveal-card")).toBeNull();
    });

    // issue #3425 — a hand reveal is immediately followed by its own picker
    // (Thoughtseize). That picker portals ABOVE this overlay, so the dialog is
    // invisible to its chooser while its window-capture key handler still eats
    // the first Space/Enter/Escape meant for the picker. Suppressed for the
    // PROMPTED viewer only.
    it("suppresses itself while this viewer holds the head pending choice", () => {
        const { container } = renderOverlay([LOOK], [{ playerId: "p1" }]);
        expect(container.firstChild).toBeNull();
    });

    it("still shows when the head pending choice belongs to the OTHER player", () => {
        const { getByText } = renderOverlay([LOOK], [{ playerId: "p2" }]);
        expect(getByText("You look at this card")).toBeTruthy();
    });

    it("renders nothing when there are no pending reveals", () => {
        const { container } = renderOverlay(undefined);
        expect(container.firstChild).toBeNull();
    });

    it("dismisses on click and does not reopen for the same id", () => {
        const { getByRole, queryByText, rerender } = renderOverlay([LOOK]);
        fireEvent.click(getByRole("button", { name: "Dismiss reveal" }));
        expect(queryByText("You look at this card")).toBeNull();
        // A reactive re-render of the SAME snapshot must not re-pop it.
        const ctx = {
            gameId: "game-id",
            playerId: "p1",
            allPlayers: [],
            showAllCards: false,
            debugAllActions: false,
            pendingReveals: [LOOK],
        } as unknown as React.ContextType<typeof GameContext>;
        rerender(
            <GameContext value={ctx}>
                <RevealNotificationOverlay />
            </GameContext>
        );
        expect(queryByText("You look at this card")).toBeNull();
    });

    it("auto-dismisses after the 5s timeout", () => {
        vi.useFakeTimers();
        const { queryByText } = renderOverlay([LOOK]);
        expect(queryByText("You look at this card")).toBeTruthy();
        act(() => {
            vi.advanceTimersByTime(4999);
        });
        expect(queryByText("You look at this card")).toBeTruthy();
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(queryByText("You look at this card")).toBeNull();
    });

    // Issue #11644 — a non-blocking box: no scrim, no key capture, so Space
    // still reaches the global Pass-priority hotkey while a reveal is up.
    it("does not block: no scrim, and Space is left to the board", () => {
        const passSpy = vi.fn();
        window.addEventListener("keydown", passSpy);
        const { queryByText, getByTestId } = renderOverlay([LOOK]);
        expect(getByTestId("reveal-box").className).toContain(
            "pointer-events-none"
        );
        expect(getByTestId("reveal-box").className).not.toContain("inset-0");
        act(() => {
            fireEvent.keyDown(window, { code: "Space", key: " " });
        });
        expect(passSpy).toHaveBeenCalledTimes(1);
        expect(queryByText("You look at this card")).toBeTruthy();
        window.removeEventListener("keydown", passSpy);
    });

    // Issue #13159 — the opponent's medallion owns the desktop's top-left
    // corner (12 px + 7rem tall = 124 px), so the box starts below it.
    it("desktop: sits on the left, below the opponent's medallion", () => {
        const { getByTestId } = renderOverlay([LOOK]);
        const classes = getByTestId("reveal-box").className.split(/\s+/);
        const top = classes.find((c) => /^top-\d+$/.test(c));
        expect(Number(top?.slice(4)) * 4).toBeGreaterThan(124);
        expect(classes.some((c) => /^left-\d+$/.test(c))).toBe(true);
    });

    it.each(["portrait", "landscape-compact"] as const)(
        "%s: keeps the top-left corner",
        (mode) => {
            viewportHolder.mode = mode;
            const { getByTestId } = renderOverlay([LOOK]);
            const classes = getByTestId("reveal-box").className.split(/\s+/);
            expect(classes).toContain("left-2");
            expect(classes).toContain("top-2");
        }
    );

    it("drains a bar over its timeout", () => {
        vi.useFakeTimers();
        const { getByTestId } = renderOverlay([LOOK]);
        expect(getByTestId("reveal-drain").style.transition).toBe("none");
        act(() => {
            vi.advanceTimersByTime(50);
        });
        const drain = getByTestId("reveal-drain");
        expect(drain.style.width).toBe("0%");
        expect(drain.style.transition).toContain(`${REVEAL_NOTIFICATION_MS}ms`);
    });

    it("uses a plural reveal heading for a multi-card public reveal", () => {
        const { getByText, getAllByTestId } = renderOverlay([
            {
                id: "probe:0:0",
                audience: ["p1"],
                source: "gitaxian-probe",
                kind: "reveal",
                cards: [
                    { instanceId: "h1", cardId: "card-a" },
                    { instanceId: "h2", cardId: "card-b" },
                ],
            },
        ]);
        expect(getByText("Revealed cards")).toBeTruthy();
        expect(getAllByTestId("reveal-card")).toHaveLength(2);
    });
});
