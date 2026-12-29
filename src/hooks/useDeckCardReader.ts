import {
    useCallback,
    useMemo,
    useRef,
    useState,
    type MouseEvent,
    type PointerEvent as ReactPointerEvent,
    type RefObject,
} from "react";
import type { CardPreviewView } from "~/components/cards/card-preview-mode-toggle";
import { useDismissFloatingPreview } from "~/hooks/useDismissFloatingPreview";
import useSessionPreviewView from "~/hooks/useSessionPreviewView";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";

export interface DeckCardHandlers {
    "data-deck-card": string;
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onClick: (e: MouseEvent<HTMLElement>) => void;
}

export interface DeckCardReader {
    /** The selected card: the last one clicked. */
    current: DeckRow | null;
    /** The card whose floating preview is open. */
    floating: DeckRow | null;
    anchorRef: RefObject<HTMLElement | null>;
    /** The card open in the Inspect Overlay (the editor: in its sheet). */
    inspected: DeckRow | null;
    onStep: { previous?: () => void; next?: () => void };
    closeInspect: () => void;
    view: CardPreviewView;
    setView: (view: CardPreviewView) => void;
    /** Move the selection to a card without a click: one that changed
     *  printing is another row. */
    select: (row: DeckRow) => void;
    /** Everything a card on the page needs to be read. */
    cardProps: (row: DeckRow) => DeckCardHandlers;
}

/**
 * How a card is read on the deck page and in the deck editor (issues #15161
 * and #15196). ONLY A CLICK changes the preview: pointing at a card never
 * does, or the way to the preview's own controls would replace it.
 *
 * With the preview column (`column`) a click fills it and nothing opens.
 * Without it, a mouse click opens the preview beside the card until Escape or
 * a press elsewhere; a tap (or a key press) opens the Inspect Overlay. A MOUSE
 * CLICK never opens the overlay.
 *
 * `order` is what ‹ › step through: the cards as the page shows them. `owned`
 * is every card of the deck, so the selected one stays up to date.
 */
export function useDeckCardReader({
    order,
    owned = order,
    column,
}: {
    order: readonly DeckRow[];
    owned?: readonly DeckRow[];
    column: boolean;
}): DeckCardReader {
    const [picked, setPicked] = useState<DeckRow | null>(null);
    const [seen, setSeen] = useState<DeckRow | null>(null);
    const [floats, setFloats] = useState(false);
    const [view, setView] = useSessionPreviewView();
    const anchorRef = useRef<HTMLElement | null>(null);
    const pointer = useRef<string | null>(null);

    const live = (row: DeckRow | null) =>
        row && (owned.find((r) => r.cardId === row.cardId) ?? row);
    const current = live(picked);
    const inspected = live(seen);
    const floating = floats && !column ? current : null;
    useDismissFloatingPreview(floating !== null, () => {
        setFloats(false);
        setPicked(null);
    });

    const cardProps = useCallback(
        (row: DeckRow): DeckCardHandlers => ({
            "data-deck-card": row.cardId,
            onPointerDown: (e) => {
                pointer.current = e.pointerType;
            },
            onClick: (e) => {
                // `detail` is 0 for a key press or an assistive click, which
                // no pointer preceded.
                const byMouse = e.detail !== 0 && pointer.current === "mouse";
                setPicked(row);
                setFloats(byMouse);
                if (column) return;
                if (byMouse) anchorRef.current = e.currentTarget;
                else setSeen(row);
            },
        }),
        [column]
    );

    // One stop per card: one in both zones would otherwise lead back to its
    // first place, and the cards past the second could not be reached.
    const stops = useMemo(() => {
        const byId = new Map(order.map((r) => [r.cardId, r]));
        return [...byId.values()];
    }, [order]);
    const at = stops.findIndex((r) => r.cardId === inspected?.cardId);
    const step = (i: number) =>
        at >= 0 && stops[i]
            ? () => {
                  setSeen(stops[i]);
                  setPicked(stops[i]);
              }
            : undefined;

    return {
        current,
        floating,
        anchorRef,
        inspected,
        onStep: { previous: step(at - 1), next: step(at + 1) },
        closeInspect: () => setSeen(null),
        view,
        setView,
        select: (row) => {
            setPicked(row);
            if (seen) setSeen(row);
        },
        cardProps,
    };
}
