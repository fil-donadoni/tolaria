import { useCallback, useEffect, useRef, useState } from "react";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";
import {
    seenHostBox,
    spreadPlacement,
    withinAll,
    type SpreadRect,
} from "~/lib/attachment-spread-placement";

/** Mouse dwell before the spread opens: brushing past the peek on the way
 *  elsewhere must not flash the whole board. */
export const SPREAD_OPEN_MS = 120;
/** Grace once the pointer leaves the peek, the host and the spread. */
export const SPREAD_CLOSE_MS = 220;

/** Floating surfaces a card of the spread opens: over them the pointer has not
 *  left it. */
const OWN_SURFACES =
    "[data-card-preview-dock],[data-card-preview-anchored],[role=menu],[role=dialog]";
/** The Pass controls, in each of the board's layouts. */
const PASS_CONTROLS =
    "[data-controller-pod],[data-controller-landscape-strip],[data-controller-bottom-bar]";

/** What the placement depends on, read when the spread opens. */
type Opened = {
    host: SpreadRect;
    viewport: { width: number; height: number };
    dock: boolean;
    controls: SpreadRect | null;
    touch: boolean;
    /** What the spread was opened on. It ends when any of these moves on. */
    nodeKey: string;
    targeting: boolean;
    /** This opening's claim on the board's highlight. */
    group: ReadonlySet<string>;
};

type SpreadInput = {
    /** The host and every attachment: the relationship the board lights. */
    nodeKey: string;
    count: number;
    /** An Aura on an Aura is in the spread: its card is captioned. */
    captioned: boolean;
    tapped: boolean;
};

/**
 * Opening and closing of the spread of a host's attachments (issue #15124).
 * Mouse: a short dwell on the peek opens it, leaving the box around peek, host
 * and spread closes it. Touch and keyboard: a tap or Enter opens it; a tap
 * elsewhere, a drag out of it or Escape closes it. A target choice starts and
 * ends with it closed, so nothing stands over the board.
 */
export function useAttachmentSpread({
    nodeKey,
    count,
    captioned,
    tapped,
}: SpreadInput) {
    /** The host's own box: the layer that draws the peek. */
    const boxRef = useRef<HTMLDivElement>(null);
    /** The layer of the peek's hit areas and badge. */
    const triggerRef = useRef<HTMLDivElement>(null);
    const spreadRef = useRef<HTMLDivElement>(null);
    const timer = useRef<number | undefined>(undefined);
    const pressedWith = useRef("");
    const [opened, setOpened] = useState<Opened | null>(null);
    const [pileOpen, setPileOpen] = useState(false);

    const place = (at: Opened) =>
        spreadPlacement(
            at.host,
            count,
            captioned,
            at.viewport,
            at.dock,
            at.controls
        );
    const channel = useArrowHighlight();
    const setGroup = channel?.setGroup;
    const targeting = channel?.targeting ?? false;
    // Ended by the board, not by the player: an attachment came or went, a
    // target choice began or ended, or another spread took the highlight (two
    // veils never stack).
    const current =
        opened !== null &&
        opened.nodeKey === nodeKey &&
        opened.targeting === targeting &&
        (!channel || channel.group === opened.group);
    const spot = current ? place(opened) : null;
    const isOpen = spot !== null;
    const byTouch = opened?.touch === true;

    const close = useCallback(() => {
        window.clearTimeout(timer.current);
        setOpened(null);
    }, []);

    function open(how: "hover" | "press") {
        window.clearTimeout(timer.current);
        const box = boxRef.current?.getBoundingClientRect();
        if (!box) return;
        const at: Opened = {
            host: seenHostBox(box, tapped),
            viewport: { width: window.innerWidth, height: window.innerHeight },
            dock: window.matchMedia("(hover: hover)").matches,
            controls:
                document
                    .querySelector(PASS_CONTROLS)
                    ?.getBoundingClientRect() ?? null,
            touch:
                how === "press" &&
                pressedWith.current !== "" &&
                pressedWith.current !== "mouse",
            nodeKey,
            targeting,
            group: new Set(nodeKey.split(" ")),
        };
        if (place(at)) {
            setOpened(at);
            // Lights the relationship: rings on its cards, the rest dimmed.
            setGroup?.(at.group);
        }
        // Too many to lay out on this screen: the scrolling pile holds any
        // number. Never on a mere hover.
        else if (how === "press") setPileOpen(true);
    }

    // A dwell under way read the board as it was: if that moves on, the timer
    // would light a relationship that never opens, and nobody would put it out.
    useEffect(
        () => () => window.clearTimeout(timer.current),
        [nodeKey, targeting, tapped]
    );

    // Released however the spread ended, which also makes that end final: an
    // opening whose claim is gone never comes back.
    const claim = isOpen ? opened?.group : undefined;
    useEffect(() => {
        if (!claim || !setGroup) return;
        return () => setGroup((now) => (now === claim ? null : now));
    }, [claim, setGroup]);

    useEffect(() => {
        if (!isOpen) return;
        let leaving = false;
        const stay = () => {
            leaving = false;
            window.clearTimeout(timer.current);
        };
        const leave = () => {
            if (leaving) return;
            leaving = true;
            timer.current = window.setTimeout(close, SPREAD_CLOSE_MS);
        };
        const inSpread = (t: Element) =>
            spreadRef.current?.contains(t) === true;
        const onMove = (e: PointerEvent) => {
            if (!(e.target instanceof Element)) return;
            // A finger moves only while it presses. Dragged out of the spread
            // (Manual Mode) it closes; pressed on the veiled board it must
            // keep the dismiss surface under it until its own click.
            if (e.pointerType !== "mouse" && !inSpread(e.target)) return;
            const rects = [
                opened?.host,
                spreadRef.current?.getBoundingClientRect(),
                ...Array.from(triggerRef.current?.children ?? [], (el) =>
                    el.getBoundingClientRect()
                ),
            ].filter((r) => r !== undefined);
            if (
                withinAll({ x: e.clientX, y: e.clientY }, rects) ||
                e.target.closest(OWN_SURFACES)
            )
                stay();
            // Dragged out by touch: the dismiss surface must be gone before the
            // drop looks for the zone under the finger.
            else if (e.pointerType !== "mouse") close();
            else leave();
        };
        const onDown = (e: PointerEvent) => {
            if (
                !(e.target instanceof Element) ||
                inSpread(e.target) ||
                triggerRef.current?.contains(e.target) ||
                e.target.closest(`${OWN_SURFACES},[data-spread-dismiss]`)
            )
                return;
            close();
        };
        // A menu or a dialog opened from the spread takes Escape first.
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (document.querySelector("[role=menu],[role=dialog]")) return;
            // One press, one dismissal: not the pause menu too.
            e.stopPropagation();
            close();
        };
        const root = document.documentElement;
        document.addEventListener("pointermove", onMove, true);
        document.addEventListener("pointerdown", onDown, true);
        document.addEventListener("keydown", onKey, true);
        root.addEventListener("mouseleave", leave);
        window.addEventListener("resize", close);
        return () => {
            document.removeEventListener("pointermove", onMove, true);
            document.removeEventListener("pointerdown", onDown, true);
            document.removeEventListener("keydown", onKey, true);
            root.removeEventListener("mouseleave", leave);
            window.removeEventListener("resize", close);
        };
    }, [isOpen, opened, close]);

    /** For everything of the peek the player can see: strips and badge. */
    const triggerProps = {
        onPointerEnter: (e: React.PointerEvent) => {
            if (e.pointerType !== "mouse" || isOpen) return;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(
                () => open("hover"),
                SPREAD_OPEN_MS
            );
        },
        onPointerLeave: () => {
            if (!isOpen) window.clearTimeout(timer.current);
        },
        // `click` does not carry its pointer type in every browser.
        onPointerDown: (e: React.PointerEvent) => {
            pressedWith.current = e.pointerType;
        },
        onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            open("press");
            pressedWith.current = "";
        },
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
        // They press the badge. The board's window hotkeys (pass, next phase)
        // cancel both whatever their target, so they must not get that far.
        onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === " " || e.key === "Enter") e.stopPropagation();
        },
    };

    return {
        boxRef,
        triggerRef,
        spreadRef,
        triggerProps,
        spot,
        byTouch,
        targeting,
        close,
        pileOpen,
        setPileOpen,
    };
}
