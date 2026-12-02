// PROTOTYPE (throwaway) — card menu (form 1: a choice ON one card), branch
// prototype/board-ground. Question: one anchored menu for abilities and mana
// choices, glued to the card, as wide as its content, above the controller
// pod. Content = the REAL activated abilities of the left-clicked permanent
// (read from its definition); picking one only reports it, nothing is sent.
import { getDefinition } from "@convex/cards";
import { LAND_SUBTYPE_MANA } from "@convex/gre/constants";
import type { ManaCost } from "~/types/cards";
import type { CardInstance } from "~/types/game";

const COLORS = ["W", "U", "B", "R", "G", "C"] as const;

export interface MenuAbility {
    id: string;
    /** the whole ability, cost included, with `{…}` tokens (rendered as
     *  symbols by `formatOracleText`) — never shortened */
    full: string;
    /** the cost part alone, e.g. "{T}:" */
    costText: string;
    /** a mana ability with a choice: one pip group per option */
    mana?: string[][];
}

/** What a left click on a permanent does. */
export type ClickPlan =
    | { kind: "today" } // nothing to choose: the click acts as it does now
    | { kind: "direct"; ability: MenuAbility } // one ability: fire it at once
    | { kind: "menu"; items: MenuAbility[] };

function symbols(cost: ManaCost | undefined): string[] {
    if (!cost) return [];
    const out: string[] = [];
    if (typeof cost.X === "number" && cost.X > 0) out.push(String(cost.X));
    else if (typeof cost.X === "string") out.push("X");
    for (const c of COLORS)
        for (let i = 0; i < (cost[c] ?? 0); i++) out.push(c);
    return out;
}

export function planFor(card: CardInstance): ClickPlan {
    const def = getDefinition(card.card.id);
    const list = def.activatedAbilities ?? [];
    // a land with two or more basic types (Underground Sea): its mana comes
    // from its subtypes (CR 305.6), not from a declared ability
    const land = (def.subtypes ?? [])
        .map((t) => (LAND_SUBTYPE_MANA as Record<string, string>)[t])
        .filter(Boolean);
    if (list.length === 0)
        return land.length > 1
            ? {
                  kind: "menu",
                  items: [
                      {
                          id: "land-mana",
                          full: "{T}: Add one mana of this land's types.",
                          costText: "{T}:",
                          mana: land.map((c) => [c]),
                      },
                  ],
              }
            : { kind: "today" };
    const items = list.map((a) => ({
        id: a.id,
        full: a.oracleText,
        costText: a.oracleText.includes(":")
            ? `${a.oracleText.split(":")[0]}:`
            : "",
        mana:
            a.manaChoices && a.manaChoices.length > 1
                ? a.manaChoices.map(symbols).filter((g) => g.length > 0)
                : undefined,
    }));
    if (list.length > 1 || items[0].mana) return { kind: "menu", items };
    const a = list[0];
    // a lone mana ability with nothing to choose taps on the click
    if (a.useStack === false) return { kind: "today" };
    // a lone ability fires at once (Arena) — unless its cost cannot be taken
    // back by cancelling the request that follows
    const unrecoverable =
        !!a.cost.sacrifice || /pay \d+ life/i.test(a.oracleText);
    return unrecoverable
        ? { kind: "menu", items }
        : { kind: "direct", ability: items[0] };
}
