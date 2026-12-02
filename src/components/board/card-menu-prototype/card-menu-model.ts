// PROTOTYPE (throwaway) — card menu (form 1: a choice ON one card), branch
// prototype/board-ground. Question: one anchored menu for abilities and mana
// choices, glued to the card, as wide as its content, above the controller
// pod. Content = the REAL activated abilities of the right-clicked permanent
// (read from its definition); picking one only reports it, nothing is sent.
import { getDefinition } from "@convex/cards";
import type { ManaCost } from "~/types/cards";
import type { CardInstance } from "~/types/game";

const COLORS = ["W", "U", "B", "R", "G", "C"] as const;

export interface MenuAbility {
    id: string;
    cost: string[];
    /** short label: the effect, without the cost */
    label: string;
    full: string;
    /** a mana ability with a choice: one pip group per option */
    mana?: string[][];
}

function symbols(cost: ManaCost | undefined): string[] {
    if (!cost) return [];
    const out: string[] = [];
    if (typeof cost.X === "number" && cost.X > 0) out.push(String(cost.X));
    else if (typeof cost.X === "string") out.push("X");
    for (const c of COLORS)
        for (let i = 0; i < (cost[c] ?? 0); i++) out.push(c);
    return out;
}

function shortLabel(text: string): string {
    const effect = text.includes(":")
        ? text.split(":").slice(1).join(":")
        : text;
    const first = effect
        .trim()
        .split(/(?<=\.)\s/)[0]
        .replace(/\.$/, "");
    return first.length > 44 ? `${first.slice(0, 42)}…` : first;
}

/** The menu a permanent would open, or null when it has no activated ability
 *  in its definition (a basic land taps on a plain click). */
export function menuFor(card: CardInstance): MenuAbility[] | null {
    const list = getDefinition(card.card.id).activatedAbilities ?? [];
    if (list.length === 0) return null;
    return list.map((a) => ({
        id: a.id,
        cost: [...symbols(a.cost.mana), ...(a.cost.tap ? ["T"] : [])],
        label: shortLabel(a.oracleText),
        full: a.oracleText,
        mana:
            a.manaChoices && a.manaChoices.length > 1
                ? a.manaChoices.map(symbols).filter((g) => g.length > 0)
                : undefined,
    }));
}
