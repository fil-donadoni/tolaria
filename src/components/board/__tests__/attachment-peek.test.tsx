// Issue #15124 — a host's attachments: counters readable at rest, the spread's
// opening and closing by mouse, touch and keyboard, and what the rest of the
// board reads from the peek (anchors, dimming, combat lift).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useLayoutEffect } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { AttachmentRow } from "~/types/battlefield";
import type { CardInstance } from "~/types/game";
import { ArrowHighlightProvider } from "~/hooks/ArrowHighlightProvider";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import { SPREAD_CLOSE_MS, SPREAD_OPEN_MS } from "~/hooks/useAttachmentSpread";
import AttachmentPeek from "../attachment-peek";

vi.mock("../../cards/card-image", () => ({ default: () => <i /> }));
vi.mock("../cards-pile", () => ({
    default: ({ open, cards }: { open: boolean; cards: unknown[] }) =>
        open ? <div data-testid="pile">{cards.length}</div> : null,
}));

const card = (id: string, extra: Partial<CardInstance> = {}): CardInstance => ({
    id,
    card: { id: `def-${id}` },
    controllerId: "me",
    ownerId: "me",
    zone: "battlefield",
    isTapped: false,
    ...extra,
});
const row = (
    id: string,
    extra: Partial<CardInstance> = {},
    depth = 0
): AttachmentRow => ({
    card: card(id, extra),
    depth,
    hostName: depth ? "Holy Strength" : "Craw Wurm",
    ringClass: "",
});

let channel: ReturnType<typeof useArrowHighlight>;
function Probe() {
    const value = useArrowHighlight();
    useLayoutEffect(() => {
        channel = value;
    });
    return null;
}

const NO_LIFT = { className: "", translate: undefined };

function mount(rows: AttachmentRow[], lift = NO_LIFT) {
    return render(
        <ArrowHighlightProvider>
            <Probe />
            <AttachmentPeek
                host={card("wurm")}
                hostName="Craw Wurm"
                rows={rows}
                lift={lift}
                renderCard={(c) => <div data-testid={`real-${c.id}`} />}
                onPileCardClick={() => {}}
                pileCaptionFor={() => null}
            />
        </ArrowHighlightProvider>
    );
}

const spread = () => document.querySelector("[data-attachment-spread]");
const veil = () => screen.queryByTestId("board-focus-veil");
const badge = () => screen.getByRole("button", { name: /attached to/ });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const mouse = { pointerType: "mouse" };
function tap(el: Element) {
    fireEvent.pointerDown(el, { pointerType: "touch" });
    fireEvent.click(el);
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("AttachmentPeek at rest", () => {
    it("shows the count and every attachment's counters, no spread", () => {
        mount([
            row("jitte", { counters: { charge: 2 } }),
            row("rancor", { counters: { charge: 4 } }),
        ]);
        expect(badge().textContent).toContain("×2");
        expect(badge().textContent).toContain("×4");
        expect(spread()).toBeNull();
    });

    it("publishes an anchor for EVERY attachment, chained and past the peek cap", () => {
        const ids = ["a", "b", "c", "d", "e", "f", "g"];
        const { container } = mount([
            row("a"),
            row("chained", {}, 1),
            ...ids.slice(1).map((id) => row(id)),
        ]);
        for (const id of [...ids, "chained"])
            expect(
                container.querySelectorAll(
                    `[data-arrow-anchor-permanent="${id}"]`
                )
            ).toHaveLength(1);
    });

    it("dims with the board when a highlight leaves the attachment out", () => {
        const { container } = mount([row("jitte"), row("rancor")]);
        act(() => channel!.setNodes(new Set(["jitte"])));
        const opacity = (id: string) =>
            container.querySelector<HTMLElement>(
                `[data-arrow-anchor-permanent="${id}"]`
            )!.style.opacity;
        expect(opacity("jitte")).toBe("1");
        expect(opacity("rancor")).toBe("0.4");
    });

    it("rides the host's combat lift, art and badge alike", () => {
        const { container } = mount([row("jitte")], {
            className: "-translate-y-8",
            translate: undefined,
        });
        const lifted = container.querySelectorAll(".-translate-y-8");
        expect(lifted).toHaveLength(2);
        expect(lifted[1].contains(badge())).toBe(true);
    });
});

describe("AttachmentPeek with a mouse", () => {
    it("opens after the dwell: real cards, veil, host and attachments lit", () => {
        mount([row("jitte"), row("leak", {}, 1)]);
        fireEvent.pointerEnter(badge(), mouse);
        wait(SPREAD_OPEN_MS - 1);
        expect(spread()).toBeNull();
        wait(1);
        expect(spread()).not.toBeNull();
        expect(screen.getByTestId("real-jitte")).toBeTruthy();
        expect(screen.getByText("on Holy Strength")).toBeTruthy();
        expect(veil()).not.toBeNull();
        expect([...channel!.group!]).toEqual(["wurm", "jitte", "leak"]);
        // A mouse leaves; it needs no surface to dismiss on.
        expect(document.querySelector("[data-spread-dismiss]")).toBeNull();
    });

    it("brushing past the peek opens nothing", () => {
        mount([row("jitte")]);
        fireEvent.pointerEnter(badge(), mouse);
        wait(SPREAD_OPEN_MS / 2);
        fireEvent.pointerLeave(badge(), mouse);
        wait(1000);
        expect(spread()).toBeNull();
    });

    it("leaving closes it after the grace; coming back in time does not", () => {
        mount([row("jitte")]);
        fireEvent.pointerEnter(badge(), mouse);
        wait(SPREAD_OPEN_MS);
        const away = { ...mouse, clientX: 900, clientY: 700 };
        fireEvent.pointerMove(document.body, away);
        wait(SPREAD_CLOSE_MS - 1);
        fireEvent.pointerMove(document.body, {
            ...mouse,
            clientX: 0,
            clientY: 0,
        });
        wait(1000);
        expect(spread()).not.toBeNull();
        fireEvent.pointerMove(document.body, away);
        wait(SPREAD_CLOSE_MS);
        expect(spread()).toBeNull();
        expect(channel!.group).toBeNull();
    });

    it("gives way to the next host's spread: two veils never stack", () => {
        const peek = (hostId: string, id: string) => (
            <AttachmentPeek
                host={card(hostId)}
                hostName={hostId}
                rows={[row(id)]}
                lift={NO_LIFT}
                renderCard={(c) => <div data-testid={`real-${c.id}`} />}
                onPileCardClick={() => {}}
                pileCaptionFor={() => null}
            />
        );
        render(
            <ArrowHighlightProvider>
                <Probe />
                {peek("wurm", "jitte")}
                {peek("djinn", "rancor")}
            </ArrowHighlightProvider>
        );
        const [first, second] = screen.getAllByRole("button", {
            name: /attached to/,
        });
        fireEvent.pointerEnter(first, mouse);
        wait(SPREAD_OPEN_MS);
        // Straight to the next host, inside the first one's grace.
        fireEvent.pointerEnter(second, mouse);
        wait(SPREAD_OPEN_MS);
        expect(screen.queryByTestId("real-jitte")).toBeNull();
        expect(screen.getByTestId("real-rancor")).toBeTruthy();
        expect(screen.getAllByTestId("board-focus-veil")).toHaveLength(1);
        // The first one's end does not put out the second one's light.
        expect([...channel!.group!]).toEqual(["djinn", "rancor"]);
    });

    it("ends when an attachment comes or goes, and stays ended", () => {
        const ui = (rows: AttachmentRow[]) => (
            <ArrowHighlightProvider>
                <AttachmentPeek
                    host={card("wurm")}
                    hostName="Craw Wurm"
                    rows={rows}
                    lift={NO_LIFT}
                    renderCard={() => null}
                    onPileCardClick={() => {}}
                    pileCaptionFor={() => null}
                />
            </ArrowHighlightProvider>
        );
        const { rerender } = render(ui([row("jitte"), row("rancor")]));
        fireEvent.click(badge());
        expect(spread()).not.toBeNull();
        rerender(ui([row("jitte")]));
        expect(spread()).toBeNull();
        rerender(ui([row("jitte"), row("rancor")]));
        expect(spread()).toBeNull();
    });
});

describe("AttachmentPeek by touch and keyboard", () => {
    it("a tap opens it over a surface that only dismisses", () => {
        mount([row("jitte")]);
        tap(badge());
        const surface = document.querySelector("[data-spread-dismiss]")!;
        // The press must leave the surface in place for its own click: gone
        // earlier, the click would land on the board card beneath.
        fireEvent.pointerDown(surface, { pointerType: "touch" });
        fireEvent.pointerMove(surface, {
            pointerType: "touch",
            clientX: 900,
            clientY: 700,
        });
        wait(1000);
        expect(spread()).not.toBeNull();
        fireEvent.click(surface);
        expect(spread()).toBeNull();
    });

    it("Enter on the badge opens it, Escape closes it", () => {
        mount([row("jitte")]);
        fireEvent.click(badge());
        expect(badge().getAttribute("aria-expanded")).toBe("true");
        expect(document.querySelector("[data-spread-dismiss]")).toBeNull();
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(spread()).toBeNull();
    });

    it("Escape goes to a menu opened from the spread first", () => {
        mount([row("jitte")]);
        fireEvent.click(badge());
        const menu = document.body.appendChild(document.createElement("div"));
        menu.setAttribute("role", "menu");
        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(spread()).not.toBeNull();
        menu.remove();
    });
});

describe("AttachmentPeek and a target choice", () => {
    it("adds no veil while the viewer chooses, and closes when the choice starts or ends", () => {
        mount([row("jitte")]);
        fireEvent.click(badge());
        act(() => channel!.setTargeting(true));
        expect(spread()).toBeNull();
        fireEvent.click(badge());
        expect(spread()).not.toBeNull();
        expect(veil()).toBeNull();
        act(() => channel!.setTargeting(false));
        expect(spread()).toBeNull();
    });
});

describe("AttachmentPeek with more attachments than the screen holds", () => {
    it("a press opens the scrolling pile, a hover nothing", () => {
        mount(Array.from({ length: 200 }, (_, i) => row(`a${i}`)));
        fireEvent.pointerEnter(badge(), mouse);
        wait(1000);
        expect(screen.queryByTestId("pile")).toBeNull();
        fireEvent.click(badge());
        expect(screen.getByTestId("pile").textContent).toBe("200");
        expect(spread()).toBeNull();
    });
});
