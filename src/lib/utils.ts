import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import type { CardInstance, DeckCard } from "~/types/game";
import {
    BEVEL_TOKEN,
    CAPS_TRACKING_TOKEN,
    RADIUS_TOKENS,
    SHADOW_TOKENS,
    TEXT_STEPS,
    themeSuffix,
} from "@/lib/catalogue-scale";

/** tailwind-merge taught the catalogue scale (issue #11625). Without it,
 *  `shadow-resting` reads as a shadow COLOUR (dropped beside
 *  `shadow-black/40`; `inset-shadow-bevel` likewise beside
 *  `inset-shadow-black/40`), `rounded-control` never displaces `rounded-sm`, and a
 *  `type-*` step never displaces a `text-sm` passed after it. A text step is
 *  a font size with its line height, so it conflicts both ways with the
 *  `font-size` group and overrides an earlier `leading-*`. */
const twMerge = extendTailwindMerge<"text-step">({
    extend: {
        theme: {
            radius: RADIUS_TOKENS.map(themeSuffix),
            shadow: SHADOW_TOKENS.map(themeSuffix),
            "inset-shadow": [themeSuffix(BEVEL_TOKEN)],
            tracking: [themeSuffix(CAPS_TRACKING_TOKEN)],
        },
        classGroups: {
            "text-step": [
                {
                    type: TEXT_STEPS.map((t) =>
                        t.utility.replace(/^type-/, "")
                    ),
                },
            ],
        },
        conflictingClassGroups: {
            "text-step": ["font-size", "leading"],
            "font-size": ["text-step"],
        },
    },
});

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export const times = (
    n: number,
    cardId: string,
    cardName: string
): DeckCard[] => Array.from({ length: n }, () => ({ cardId, cardName }));

/** Groups deck cards by cardId for display (e.g. "4x Lightning Bolt"). */
export const groupDeckCards = (cards: DeckCard[]) => {
    const grouped = new Map<
        string,
        { cardId: string; cardName: string; quantity: number }
    >();

    for (const card of cards) {
        const existing = grouped.get(card.cardId);
        if (existing) {
            existing.quantity++;
        } else {
            grouped.set(card.cardId, {
                cardId: card.cardId,
                cardName: card.cardName,
                quantity: 1,
            });
        }
    }

    return [...grouped.values()];
};

export const shuffleCards = (cards: CardInstance[]) => {
    const arrayCopy = [...cards];

    for (let i = arrayCopy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [arrayCopy[i], arrayCopy[j]] = [arrayCopy[j], arrayCopy[i]];
    }

    return arrayCopy;
};
