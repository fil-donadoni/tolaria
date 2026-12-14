// The ONE sheet (PRD #11621 §I, issue #11633): bottom mode's grip,
// swipe-to-dismiss, scrim, hairline edge, height cap, title/footer, and the
// side mode that must keep working. The gesture cases were the controller
// phase sheet's (issue #1761); they now pin the shared gesture every bottom
// sheet inherits.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { Sheet, SheetContent, SheetTitle } from "../sheet";

// happy-dom elements lack pointer capture; stub so set/has/releasePointerCapture
// are no-ops. The touch-transfer case overrides `hasPointerCapture` itself.
beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    Element.prototype.releasePointerCapture = vi.fn();
});

function renderBottom(
    onClose = vi.fn(),
    extra: Partial<React.ComponentProps<typeof SheetContent>> = {}
) {
    const utils = render(
        <Sheet open onOpenChange={(next) => !next && onClose()}>
            <SheetContent side="bottom" title="Sheet" {...extra}>
                <button type="button">Body button</button>
            </SheetContent>
        </Sheet>
    );
    const grip = document.querySelector('[data-slot="sheet-grip"]')!;
    const panel = document.querySelector(
        '[data-slot="sheet-content"]'
    ) as HTMLElement;
    return { ...utils, grip, panel, onClose };
}

function pressGrip(grip: Element, clientY: number) {
    fireEvent.pointerDown(grip, { pointerId: 1, button: 0, clientY });
}

describe("Sheet — bottom mode frame", () => {
    it("renders nothing when closed", () => {
        render(
            <Sheet open={false}>
                <SheetContent side="bottom" title="Sheet">
                    Body
                </SheetContent>
            </Sheet>
        );
        expect(screen.queryByText("Body")).toBeNull();
    });

    it("draws the grip, the shared scrim, the hairline top edge and the height cap", () => {
        const { grip, panel } = renderBottom();
        expect(grip.querySelector(".h-1.w-10.rounded-full")).not.toBeNull();
        expect(
            document.querySelector('[data-slot="sheet-overlay"]')!.className
        ).toContain("modal-scrim");
        expect(panel.className).toContain("border-[var(--hairline)]");
        expect(panel.className).toContain("max-h-[calc(100dvh-2rem)]");
        // One z layer, never `z-50` beside `z-modal` (the utility would win
        // the cascade and bury the panel under its scrim).
        expect(panel.className.split(/\s+/)).toContain("z-modal");
        expect(panel.className.split(/\s+/)).not.toContain("z-50");
    });

    it("names the dialog by its title and closes through the shared close button", () => {
        const { onClose } = renderBottom();
        expect(screen.getByRole("dialog", { name: "Sheet" })).toBeTruthy();
        const close = screen.getByRole("button", { name: "Close sheet" });
        const tokens = close.className.split(/\s+/);
        expect(tokens).toContain("btn-tone-ghost");
        expect(tokens).toContain("min-h-[var(--touch-min)]");
        fireEvent.click(close);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    // Issue #12663: the swipe used to close through a visually-hidden
    // `<button class="sr-only">` — a zero-size control on every open bottom
    // sheet, which `check:ui`'s `ctrlsZero` Floor reads as a collapsed,
    // untappable button. The panel holds the controls a user can see, no
    // more: the title row's close and the body's own.
    it("mounts no hidden control: the panel's buttons are the visible ones", () => {
        const { panel } = renderBottom();
        const buttons = [...panel.querySelectorAll("button")].map(
            (b) => b.getAttribute("aria-label") ?? b.textContent
        );
        expect(buttons).toEqual(["Close sheet", "Body button"]);
    });

    it("closes on Escape, and a click inside the body does not close", () => {
        const { onClose } = renderBottom();
        fireEvent.click(screen.getByText("Body button"));
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.keyDown(document.activeElement ?? document.body, {
            key: "Escape",
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("renders a footer outside the scrolling body", () => {
        renderBottom(vi.fn(), { footer: <div>Footer CTA</div> });
        const footer = screen.getByText("Footer CTA");
        const body = screen.getByText("Body button").parentElement!;
        expect(body.className).toContain("overflow-y-auto");
        expect(body.contains(footer)).toBe(false);
    });
});

describe("Sheet — swipe-to-dismiss on the grip (one gesture, issue #1761)", () => {
    it("dragging down past the threshold and releasing closes", () => {
        const { grip, onClose } = renderBottom();
        pressGrip(grip, 0);
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 100 });
        fireEvent.pointerUp(grip, { pointerId: 1, clientY: 100 });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    // `fireEvent` wraps every call in `act()`, which flushes React before
    // returning, so it cannot reproduce the real race: the last move's offset
    // render still pending when the discrete `pointerup` fires. Raw
    // `dispatchEvent` lets React's scheduler decide; a commit that read the
    // offset STATE (not the live ref) never closes here.
    it("commit reads the live ref offset, not a possibly-stale render", () => {
        const { grip, onClose } = renderBottom();
        const fire = (type: string, clientY: number) =>
            grip.dispatchEvent(
                new PointerEvent(type, {
                    pointerId: 1,
                    button: 0,
                    clientY,
                    bubbles: true,
                    cancelable: true,
                })
            );
        fire("pointerdown", 0);
        fire("pointermove", 100);
        fire("pointerup", 100);
        act(() => {});
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("releasing short springs back without closing", () => {
        const { grip, panel, onClose } = renderBottom();
        pressGrip(grip, 0);
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 30 });
        expect(panel.style.transform).toBe("translateY(30px)");
        fireEvent.pointerUp(grip, { pointerId: 1, clientY: 30 });
        expect(onClose).not.toHaveBeenCalled();
        expect(panel.style.transform).toBe("");
    });

    it("a sub-deadzone press moves nothing and closes nothing", () => {
        const { grip, panel, onClose } = renderBottom();
        pressGrip(grip, 0);
        // Asserted BEFORE the release: a release always resets the offset, so
        // checking only after it would pass with the deadzone deleted.
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 2 });
        expect(panel.style.transform).toBe("");
        fireEvent.pointerUp(grip, { pointerId: 1, clientY: 2 });
        expect(onClose).not.toHaveBeenCalled();
    });

    // A touch pointerdown gives the pressed pill implicit capture; the grip's
    // own `setPointerCapture` transfers it away and fires `lostpointercapture`
    // ON THE PILL, bubbling up. Committing on that would end the drag on its
    // first move.
    it("a pill→grip capture transfer does not kill an active drag (touch)", () => {
        Element.prototype.hasPointerCapture = vi.fn(() => true);
        const { grip, onClose } = renderBottom();
        const pill = grip.firstElementChild as HTMLElement;
        fireEvent.pointerDown(pill, { pointerId: 1, button: 0, clientY: 0 });
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 20 });
        fireEvent.lostPointerCapture(pill, { pointerId: 1 });
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 150 });
        fireEvent.pointerUp(grip, { pointerId: 1, clientY: 150 });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("a pointercancel mid-drag aborts without closing, and the press does not linger", () => {
        const { grip, panel, onClose } = renderBottom();
        pressGrip(grip, 0);
        fireEvent.pointerMove(grip, { pointerId: 1, clientY: 100 });
        expect(panel.style.transform).toBe("translateY(100px)");
        fireEvent.pointerCancel(grip, { pointerId: 1 });
        expect(onClose).not.toHaveBeenCalled();
        expect(panel.style.transform).toBe("");
        fireEvent.pointerUp(grip, { pointerId: 1, clientY: 100 });
        expect(onClose).not.toHaveBeenCalled();
    });
});

describe("Sheet — side mode", () => {
    it("has no grip and keeps its own close button", () => {
        render(
            <Sheet open>
                <SheetContent side="left">
                    <SheetTitle>Debug</SheetTitle>
                </SheetContent>
            </Sheet>
        );
        expect(document.querySelector('[data-slot="sheet-grip"]')).toBeNull();
        expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
        expect(
            document.querySelector('[data-slot="sheet-overlay"]')!.className
        ).not.toContain("modal-scrim");
    });
});
