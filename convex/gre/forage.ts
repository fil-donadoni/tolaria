// Forage (CR 701.61) — the two halves of the keyword action.
//
// CR 701.61a: To forage means "Exile three cards from your graveyard or
//   sacrifice a Food."
//
// The forager chooses ONE half, and may choose only a half they can perform
// in full (CR 118.3 — three cards, never two; a Food they control). This
// module names the halves and decides which are open; the `forage` Op
// (`gre/effects/interpreter.ts`) asks, picks and performs. Nothing here moves
// a card.

import { ConvexError } from "convex/values";
import type { PermanentFilter } from "../cards/filters";
import type { ActivatedAbility, AdditionalCostLeg } from "../cards/types";
import type { GameState } from "./state/declarations";

/** CR 701.61a — the cards the graveyard half exiles. */
export const FORAGE_EXILE_COUNT = 3;

/** CR 701.61a — the permanent the sacrifice half gives up: a Food (CR
 *  205.3g, an artifact subtype). */
export const FORAGE_FOOD_FILTER: PermanentFilter = { subtypes: "Food" };

/** The two halves, by the option id the forager's pick names. */
export type ForageHalf = "exile" | "sacrifice";

/** The label each half carries on the forager's pick. */
export const FORAGE_HALF_LABEL: Record<ForageHalf, string> = {
    exile: "Exile three cards from your graveyard",
    sacrifice: "Sacrifice a Food",
};

/** CR 701.61a + CR 118.3 — the halves a player can perform right now, in
 *  printed order: the graveyard half needs three cards in their graveyard,
 *  the sacrifice half a Food they control. Empty = they cannot forage. */
export function openForageHalves(
    graveyardCount: number,
    foodCount: number
): ForageHalf[] {
    const halves: ForageHalf[] = [];
    if (graveyardCount >= FORAGE_EXILE_COUNT) halves.push("exile");
    if (foodCount >= 1) halves.push("sacrifice");
    return halves;
}

/** CR 701.61a — a cost that carries `forage: true`, flattened onto the leg the
 *  chosen half pays with: the graveyard half is an ordinary "exile three cards
 *  from your graveyard" leg, the Food half an ordinary "sacrifice a Food" leg.
 *  `forage` STAYS on the result: it is how the commit knows the payment was a
 *  forage ("Whenever you forage"). Every picker, gate and payer downstream
 *  reads the flat legs and needs no forage branch of its own. */
export function flattenForageCost(
    cost: ActivatedAbility["cost"],
    half: ForageHalf
): ActivatedAbility["cost"] {
    return half === "exile"
        ? {
              ...cost,
              exileFromGraveyard: { count: FORAGE_EXILE_COUNT, owner: "you" },
          }
        : { ...cost, sacrificeFilter: FORAGE_FOOD_FILTER };
}

/** CR 602.2b / 118.3 — the half a forage cost is paid with: the announced one
 *  when it is open, the only open one when nothing was announced. Two open
 *  halves and no announcement is refused — the choice is the payer's. */
export function chooseForageHalf(
    open: readonly ForageHalf[],
    announced: ForageHalf | undefined
): ForageHalf {
    if (announced !== undefined) {
        if (!open.includes(announced))
            throw new ConvexError("You can't forage that way");
        return announced;
    }
    if (open.length === 0) throw new ConvexError("You can't forage");
    if (open.length > 1) throw new ConvexError("Choose how to forage");
    return open[0];
}

/** CR 701.61a — a half has been performed: queue FORAGED so "Whenever you
 *  forage" sees it in the next trigger scan. The one emitter, shared by the
 *  `forage` Op and every forage cost. */
export function queueForaged(state: GameState, playerId: string): void {
    state.pendingEvents = (state.pendingEvents ?? []).concat([
        { type: "FORAGED", playerId },
    ]);
}

/** CR 601.2b / 701.61a — forage as an additional cost: one leg per half. */
export const FORAGE_ADDITIONAL_COST_LEGS: readonly AdditionalCostLeg[] = [
    {
        id: "forage-exile",
        label: "Forage: exile three cards from your graveyard",
        forage: true,
        exileFromGraveyard: { count: FORAGE_EXILE_COUNT },
    },
    {
        id: "forage-sacrifice",
        label: "Forage: sacrifice a Food",
        forage: true,
        sacrificeFilter: FORAGE_FOOD_FILTER,
    },
];
