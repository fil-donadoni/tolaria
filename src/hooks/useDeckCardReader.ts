import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type FocusEvent,
    type MouseEvent,
    type PointerEvent as ReactPointerEvent,
    type RefObject,
} from "react";
import type { CardPreviewView } from "~/components/cards/card-preview-mode-toggle";
import useSessionPreviewView from "~/hooks/useSessionPreviewView";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";

/** How long the pointer rests on a card before its preview opens. */
const DWELL_MS = 120;
/** How long it may be off the card before the preview closes: long enough to
 *  cross into the preview and use its tabs. */
const GRACE_MS = 140;

export interface DeckCardHandlers {
    "data-deck-card": string;
    onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onFocus: (e: FocusEvent<HTMLElement>) => void;
    onClick: (e: MouseEvent<HTMLElement>) => void;
}

export interface DeckCardReader {
    /** The card being read, in the column or beside the pointer. */
    current: DeckRow | null;
    /** The card whose floating preview is open. */
    hovered: DeckRow | null;
    anchorRef: RefObject<HTMLElement | null>;
    /** The card open in the Inspect Overlay. */
    inspected: DeckRow | null;
    onStep: { previous?: () => void; next?: () => void };
    closeInspect: () => void;
    view: CardPreviewView;
    setView: (view: CardPreviewView) => void;
    /** Everything a card on the page needs to be read. */
    cardProps: (row: DeckRow) => DeckCardHandlers;
}

/**
 * How a card is read on the deck page (issue #15161).
 *
 * With the preview column (`column`), pointing, focusing or tapping fills it
 * and nothing opens. Without it, a resting mouse opens the preview beside the
 * card, and a tap (or the keyboard) opens the Inspect Overlay. A MOUSE CLICK
 * never opens it: the mouse already has its preview.
 *
 * `order` is what ‹ › step through: the cards as the page shows them.
 */
export function useDeckCardReader({
    order,
    column,
}: {
    order: readonly DeckRow[];
    column: boolean;
}): DeckCardReader {
    const [hovered, setHovered] = useState<DeckRow | null>(null);
    const [inspected, setInspected] = useState<DeckRow | null>(null);
    const [pointed, setPointed] = useState<DeckRow | null>(null);
    const [view, setView] = useSessionPreviewView();
    const anchorRef = useRef<HTMLElement | null>(null);
    const pointer = useRef<string | null>(null);
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(timer.current), []);

    const later = useCallback((ms: number, run: () => void) => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(run, ms);
    }, []);

    // Entering the floating preview keeps it open, so its tabs stay usable.
    const floats = hovered !== null && !column;
    useEffect(() => {
        if (!floats) return;
        const onOver = (e: PointerEvent) => {
            if (!(e.target instanceof Element)) return;
            if (e.target.closest("[data-card-preview-anchored]"))
                window.clearTimeout(timer.current);
            else if (!e.target.closest("[data-deck-card]"))
                later(GRACE_MS, () => setHovered(null));
        };
        document.addEventListener("pointerover", onOver);
        return () => document.removeEventListener("pointerover", onOver);
    }, [floats, later]);

    const cardProps = useCallback(
        (row: DeckRow): DeckCardHandlers => ({
            "data-deck-card": row.cardId,
            onPointerEnter: (e) => {
                if (e.pointerType !== "mouse") return;
                const el = e.currentTarget;
                setPointed(row);
                later(DWELL_MS, () => {
                    anchorRef.current = el;
                    setHovered(row);
                });
            },
            onPointerLeave: (e) => {
                if (e.pointerType !== "mouse") return;
                later(GRACE_MS, () => setHovered(null));
            },
            onPointerDown: (e) => {
                pointer.current = e.pointerType;
            },
            onFocus: () => setPointed(row),
            onClick: (e) => {
                setPointed(row);
                // `detail` is 0 for a key press or an assistive click, which
                // no pointer preceded.
                const byMouse = e.detail !== 0 && pointer.current === "mouse";
                if (column || byMouse) return;
                window.clearTimeout(timer.current);
                setHovered(null);
                setInspected(row);
            },
        }),
        [column, later]
    );

    // One stop per card: one in both zones would otherwise lead back to its
    // first place, and the cards past the second could not be reached.
    const stops = useMemo(() => {
        const byId = new Map(order.map((r) => [r.cardId, r]));
        return [...byId.values()];
    }, [order]);
    const at = stops.findIndex((r) => r.cardId === inspected?.cardId);
    const step = (i: number) =>
        at >= 0 && stops[i] ? () => setInspected(stops[i]) : undefined;

    return {
        current: column ? pointed : hovered,
        hovered: column ? null : hovered,
        anchorRef,
        inspected,
        onStep: { previous: step(at - 1), next: step(at + 1) },
        closeInspect: () => setInspected(null),
        view,
        setView,
        cardProps,
    };
}
