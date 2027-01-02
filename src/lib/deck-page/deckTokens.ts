import type { EffectTokenSpec, EffectValue } from "@convex/cards/types";
import { definitionOfDeckEntry } from "~/lib/deckCardShape";
import type { DeckCard } from "~/types/game";

/** A token the deck can make (issue #15161). */
export interface DeckToken {
    key: string;
    spec: EffectTokenSpec;
    /** The printing whose edition names the token's art. */
    sourceId: string;
    /** Names of the cards that make it. */
    makers: string[];
    /** Their printings in this deck. */
    makerIds: string[];
}

/** A token's printed power or toughness: "X" when only the resolution knows
 *  it (Skyclave Apparition's X/X, issue #15647). */
export function tokenSizeLabel(
    value: EffectValue | undefined
): number | "X" | undefined {
    return value === undefined || typeof value === "number" ? value : "X";
}

/** Every `createToken` Op inside a Card Definition, however deep: an Effect
 *  Script nests Ops in modes, branches and granted abilities. */
function tokenSpecsIn(root: unknown): EffectTokenSpec[] {
    const found: EffectTokenSpec[] = [];
    const seen = new WeakSet<object>();
    const walk = (node: unknown) => {
        if (typeof node !== "object" || node === null || seen.has(node)) return;
        seen.add(node);
        const op = node as { op?: unknown; token?: EffectTokenSpec };
        if (op.op === "createToken" && op.token?.name) found.push(op.token);
        for (const child of Object.values(node)) walk(child);
    };
    walk(root);
    return found;
}

export function deckTokens(cards: readonly DeckCard[]): DeckToken[] {
    const tokens = new Map<string, DeckToken>();
    const read = new Set<string>();
    for (const card of cards) {
        if (read.has(card.cardId)) continue;
        read.add(card.cardId);
        const def = definitionOfDeckEntry(card.cardId, card);
        if (!def) continue;
        for (const spec of tokenSpecsIn(def)) {
            const key = `${spec.name}|${tokenSizeLabel(spec.power)}|${tokenSizeLabel(spec.toughness)}`;
            const token = tokens.get(key) ?? {
                key,
                spec,
                sourceId: card.cardId,
                makers: [],
                makerIds: [],
            };
            if (!token.makers.includes(def.name)) token.makers.push(def.name);
            if (!token.makerIds.includes(card.cardId))
                token.makerIds.push(card.cardId);
            tokens.set(key, token);
        }
    }
    return [...tokens.values()];
}
