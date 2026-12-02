// PROTOTYPE (throwaway) — card menu (form 1: a choice ON one card), branch
// prototype/board-ground. Question: one anchored menu for abilities and mana
// choices, glued to the card, as wide as its content, above the controller
// pod. Content = the REAL activated abilities of the right-clicked permanent
// (read from its definition); picking one only reports it, nothing is sent.
import { getDefinition } from "@convex/cards";
import { LAND_SUBTYPE_MANA } from "@convex/gre/constants";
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

/** The menu a left click on a permanent opens, or null when the click needs
 *  no choice (basic land, a single ability) and stays today's behaviour. */
export function menuFor(card: CardInstance): MenuAbility[] | null {
    const def = getDefinition(card.card.id);
    const list = def.activatedAbilities ?? [];
    // a land with two or more basic types (Underground Sea): its mana comes
    // from its subtypes (CR 305.6), not from a declared ability
    const land = (def.subtypes ?? [])
        .map((t) => (LAND_SUBTYPE_MANA as Record<string, string>)[t])
        .filter(Boolean);
    if (list.length === 0 && land.length > 1)
        return [
            {
                id: "land-mana",
                cost: ["T"],
                label: "Add mana",
                full: "Tap for one of this land's colours",
                mana: land.map((c) => [c]),
            },
        ];
    if (list.length === 0) return null;
    // a lone mana ability with nothing to choose taps on the click (Llanowar
    // Elves); a lone non-mana ability still shows its one bar
    if (
        list.length === 1 &&
        list[0].useStack === false &&
        !((list[0].manaChoices?.length ?? 0) > 1)
    )
        return null;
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
