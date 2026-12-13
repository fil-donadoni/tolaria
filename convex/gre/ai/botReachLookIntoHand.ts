/**
 * Does a spell look at the top of the holder's own library and put cards from
 * among them into the holder's hand ("Look at the top seven cards of your
 * library. Put two of them into your hand", "You may reveal a creature card
 * from among them and put it into your hand")?
 *
 * Such a spell is worth the cards it keeps, and the position's filler library
 * is basic lands the evaluator prices at nothing once the lands are down: the
 * caster trades the card it holds (priced as the cards it selects) for basics
 * and passing is right. The spell read `never-chosen` — a limit of the
 * harness, not a fact about the Bot. A look into hand is no `draw`, so
 * `drawsForController` misses it; this predicate gives the pose the same
 * sweetening, a library holding the drawn spell. The claim stands only when
 * that spell is a card the look may keep: a filter it fails ("an instant
 * card") finds nothing in the sweetened library either, and makes no claim.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import { tryGetCardByName } from "../../cards";
import type { CardDefinition, EffectCardFilter } from "../../cards/types";
import { definitionMatchesFilter } from "../alternativeCost";

/** The `filter` of every `lookDistribute` that keeps cards from the
 *  controller's own library into hand, at any depth of the script; `null`
 *  stands for an unfiltered keep. */
function handKeepFilters(
    node: unknown,
    out: (EffectCardFilter | null)[]
): void {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) handKeepFilters(node[i], out);
        return;
    }
    if (node === null || typeof node !== "object") return;
    const rec = node as Record<string, unknown>;
    if (
        rec.op === "lookDistribute" &&
        rec.player === "controller" &&
        rec.keepTo === "hand"
    )
        out.push((rec.filter as EffectCardFilter | undefined) ?? null);
    const values = Object.values(rec);
    for (let i = 0; i < values.length; i++) handKeepFilters(values[i], out);
}

/** Does the spell keep cards from the holder's own library into hand, and
 *  may it keep `drawnSpell` — the card the pose stocks the library with? */
export function looksIntoHand(
    def: CardDefinition,
    drawnSpell: string
): boolean {
    const filters: (EffectCardFilter | null)[] = [];
    handKeepFilters(def.effects ?? [], filters);
    handKeepFilters(def.modes ?? [], filters);
    if (filters.length === 0) return false;
    const candidate = tryGetCardByName(drawnSpell);
    if (candidate === null || candidate === undefined) return false;
    return filters.some(
        (f) => f === null || definitionMatchesFilter(candidate, f)
    );
}
