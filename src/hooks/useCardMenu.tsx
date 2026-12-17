import { useRef, useState, type ReactNode } from "react";
import CardChoiceMenu from "~/components/board/card-choice-menu";
import { useOneClickAbility } from "~/hooks/useOneClickAbility";
import type { ClickPlan, MenuManaOption } from "~/types/battlefield";

type CardMenuInput = {
    /** What a click on the card does now. Asked on the click and on every
     *  render while the menu is open, so an open menu never offers what the
     *  game no longer allows. */
    plan: () => ClickPlan;
    onActivate: (
        abilityId: string,
        keepPriority: boolean,
        option?: MenuManaOption
    ) => void;
    /** The card's plain click: tap, pay, pick. */
    onPlainClick?: (e: React.MouseEvent) => void;
    /** The plain click fires even when the menu opens (the Manual Board, whose
     *  every permanent has verbs and whose first gesture is the tap). Mouse
     *  only: a touch opens the sheet and nothing else. */
    alwaysPlainClick?: boolean;
};

type CardMenuHandle = {
    onClick: (e: React.MouseEvent) => void;
    onTouchStart: () => void;
    /** The open menu, or null. Rendered beside the card, never inside it. */
    menu: ReactNode;
};

/** The left click of a card (PRD #11621 §B): carries out the click plan, and
 *  owns the Card Menu it may open. The right click and the long press stay the
 *  card preview's. */
export function useCardMenu({
    plan,
    onActivate,
    onPlainClick,
    alwaysPlainClick = false,
}: CardMenuInput): CardMenuHandle {
    const [oneClickAbility] = useOneClickAbility();
    const [opened, setOpened] = useState<{
        anchor: Element;
        viaTouch: boolean;
        paying: boolean;
    } | null>(null);
    const touched = useRef(false);

    const current = opened ? plan() : null;
    const items =
        current?.kind === "menu"
            ? current.items
            : current?.kind === "direct"
              ? [current.ability]
              : null;
    // The choice is gone, or the payment it was opened for has ended: a pick
    // now would tap for mana nobody asked for.
    if (opened && (!items || isPaying(current) !== opened.paying))
        setOpened(null);

    function onClick(e: React.MouseEvent) {
        const viaTouch = touched.current;
        touched.current = false;
        // What the card opens (a dialog, a picker, the confirm pill) is a
        // portal: outside it in the DOM, still its child in the React tree, so
        // a click in there bubbles back here. It is never this card's click.
        if (!e.currentTarget.contains(e.target as Node)) return;
        const next = plan();
        if (next.kind === "today") {
            onPlainClick?.(e);
            return;
        }
        if (viaTouch) {
            e.preventDefault();
            e.stopPropagation();
        } else if (alwaysPlainClick) onPlainClick?.(e);
        if (opened) {
            setOpened(null);
            return;
        }
        if (next.kind === "direct" && oneClickAbility) {
            onActivate(next.ability.id, !viaTouch && (e.ctrlKey || e.metaKey));
            return;
        }
        setOpened({
            anchor: e.currentTarget,
            viaTouch,
            paying: isPaying(next),
        });
    }

    return {
        onClick,
        onTouchStart: () => {
            touched.current = true;
        },
        menu: opened && items && (
            <CardChoiceMenu
                items={items}
                anchor={opened.anchor}
                viaTouch={opened.viaTouch}
                onSelect={(ability, keepPriority, option) =>
                    onActivate(ability.id, keepPriority, option)
                }
                onClose={() => setOpened(null)}
            />
        ),
    };
}

function isPaying(plan: ClickPlan | null): boolean {
    return plan?.kind === "menu" && plan.paying === true;
}
