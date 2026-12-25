import type {
    ActivatedAbility,
    CardDefinition,
    ManaCost,
} from "@convex/cards/types";
import {
    applyCostModifiers,
    getCostModifiers,
    normalizeManaCost,
    type GameState,
} from "@convex/gre/state";
import { manaCostToString } from "~/lib/card-utils";
import type { CardInstance, Player } from "~/types/game";

/** The slice of the game context the live-cost fold reads. */
export type LiveCostCtx = {
    allPlayers: Player[];
    playerId: string;
    activePlayerId?: string;
};

/** One activated ability whose live cost differs from its printed one. */
export type AbilityCostChange = {
    abilityId: string;
    oracleText: string;
    live: string;
    printed: string;
};

/** CR 601.2f — the SAME `getCostModifiers` + `applyCostModifiers` pair every
 *  server cast/activation path runs (ADR 0074: pure engine module, no second
 *  copy of the modifier logic), folded over the projected battlefield the
 *  preview holds. The projection is a structural subset of `GameState`; the
 *  fold reads only `players`, `activePlayerId` and `priorityPlayerId`.
 *
 *  A cost the engine prices another way is left printed (null): a variable
 *  {X}, a Phyrexian pip (what it owes depends on the pips paid with life, CR
 *  107.4f), a monocolour-hybrid pip (it folds to generic and would misprint). */
function liveCostString(
    ctx: LiveCostCtx,
    card: CardInstance,
    kind: "spell" | "ability",
    printed: ManaCost,
    ability?: ActivatedAbility
): { live: string; printed: string } | null {
    if (
        typeof printed.X === "string" ||
        printed.phyrexian ||
        printed.hybridGeneric
    )
        return null;
    const state = {
        players: ctx.allPlayers,
        // A self-reduction conditioned on a target is previewed as earned while
        // a permanent on the board meets it. One that wants a SPELL reads the
        // stack; the preview holds none, so it prices as "no such spell".
        stack: [],
        activePlayerId: ctx.activePlayerId,
        priorityPlayerId: ctx.playerId,
    } as unknown as GameState;
    // The exile-cast tax rides the grant record and prices through the exile
    // route (sorcery timing, designations) — state this projection does not
    // carry — so the card is priced without it and stays printed there.
    const { castFromExileCostIncrease: _tax, ...priced } =
        card as CardInstance & {
            castFromExileCostIncrease?: ManaCost;
        };
    const base = normalizeManaCost(printed);
    const before = manaCostToString(base);
    const live = { ...base };
    applyCostModifiers(
        live,
        getCostModifiers(
            state,
            priced as never,
            kind,
            ability,
            // CR 601.2a / 602.2b — "you" is the would-be caster/activator.
            card.controllerId ?? ctx.playerId
        )
    );
    const after = manaCostToString(live);
    return after === before
        ? null
        : { live: after, printed: manaCostToString(printed) };
}

function isInViewerHand(ctx: LiveCostCtx, card: CardInstance): boolean {
    return ctx.allPlayers.some((p) => p.hand.some((c) => c?.id === card.id));
}

/** The live cast cost of a card in a hand, or null when it equals the printed
 *  one (or the card is not a spell-to-be). */
export function liveSpellCost(
    ctx: LiveCostCtx,
    card: CardInstance,
    printed: ManaCost | undefined
): string | null {
    if (!printed || !isInViewerHand(ctx, card)) return null;
    return liveCostString(ctx, card, "spell", printed)?.live ?? null;
}

/** Native activated abilities whose live activation cost differs from the
 *  printed one. A hand card offers only its hand-activated abilities
 *  (`cost.discardThis`, CR 113.6j); a permanent every other one. */
export function liveAbilityCosts(
    ctx: LiveCostCtx,
    card: CardInstance,
    def: CardDefinition | null | undefined
): AbilityCostChange[] {
    const inHand = isInViewerHand(ctx, card);
    const changes: AbilityCostChange[] = [];
    for (const ability of def?.activatedAbilities ?? []) {
        if (!ability.cost.mana || !ability.oracleText) continue;
        if (inHand !== (ability.cost.discardThis === true)) continue;
        const change = liveCostString(
            ctx,
            card,
            "ability",
            ability.cost.mana,
            ability
        );
        if (change)
            changes.push({
                abilityId: ability.id,
                oracleText: ability.oracleText,
                ...change,
            });
    }
    return changes;
}

function totalMana(cost: string): number {
    let total = 0;
    for (const [, sym] of cost.matchAll(/\{([^}]+)\}/g)) {
        total += /^\d+$/.test(sym) ? Number(sym) : 1;
    }
    return total;
}

/** Whether a live cost reads dearer than the printed one — the tint the
 *  preview gives it (an increase is a tax, never the "buff" green). */
export function isCostRaised(live: string, printed: string): boolean {
    return totalMana(live) > totalMana(printed);
}
