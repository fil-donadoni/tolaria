// PROTOTYPE — "this printing in the whole game". The app already keeps these per
// user on the server (`userCardPrints`); here they stay in localStorage.
import { useCallback, useState } from "react";
import type { CardPrinting } from "@convex/cards/catalogue";
import { foldCardName } from "@convex/cards/textNormalize";

const KEY = "tolaria:proto:preferredPrints";
type Preferred = Record<string, CardPrinting>;

function read(): Preferred {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {
        return {};
    }
}

export function usePrintingPreferences() {
    const [all, setAll] = useState(read);
    const preferred = useCallback(
        (name: string): CardPrinting | undefined => all[foldCardName(name)],
        [all]
    );
    const prefer = useCallback((name: string, print: CardPrinting) => {
        const next = {
            ...read(),
            [foldCardName(name)]: {
                printId: print.printId,
                setCode: print.setCode,
            },
        };
        try {
            localStorage.setItem(KEY, JSON.stringify(next));
        } catch {
            // Kept for this visit only.
        }
        setAll(next);
    }, []);
    return { preferred, prefer };
}
