// PROTOTYPE — throwaway. The tokens a deck can make, read off the
// `createToken` Ops of its Card Definitions.
import type { TokenSpec } from "@convex/cards/types";
import type { LobbyDeck } from "~/lib/deckTypes";
import { definitionOfDeckEntry } from "~/lib/deckCardShape";

export interface DeckToken {
    spec: TokenSpec;
    /** Card whose printing names the token's art. */
    sourceId: string;
    makers: string[];
}

function specsIn(root: unknown): TokenSpec[] {
    const found: TokenSpec[] = [];
    const seen = new WeakSet<object>();
    const walk = (node: unknown) => {
        if (typeof node !== "object" || node === null || seen.has(node)) return;
        seen.add(node);
        const op = node as { op?: unknown; token?: TokenSpec };
        if (op.op === "createToken" && op.token?.name) found.push(op.token);
        for (const child of Object.values(node)) walk(child);
    };
    walk(root);
    return found;
}

export function deckTokens(cards: LobbyDeck["cards"]): DeckToken[] {
    const out = new Map<string, DeckToken>();
    for (const c of cards) {
        const def = definitionOfDeckEntry(c.cardId, c);
        if (!def) continue;
        for (const spec of specsIn(def)) {
            const key = `${spec.name}|${spec.power}|${spec.toughness}`;
            const token = out.get(key) ?? {
                spec,
                sourceId: c.cardId,
                makers: [],
            };
            if (!token.makers.includes(def.name)) token.makers.push(def.name);
            out.set(key, token);
        }
    }
    return [...out.values()];
}
