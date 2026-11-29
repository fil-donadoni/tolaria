/**
 * What the Bot-play sweep puts OUTSIDE THE GAME for a card that brings a card
 * in from there (CR 400.11b — the Wish cards: "You may reveal a sorcery card
 * you own from outside the game and put it into your hand") or lets its
 * controller play one from there (Wish: "You may play a card you own from
 * outside the game this turn", issue #9473).
 *
 * A generated position has no sideboard, so the wish finds nothing and the
 * spell pays its mana to exile itself: passing is right, and the card read
 * `never-chosen` — a limit of the harness, not a fact about the Bot. The
 * holder's sideboard (CR 400.11a) learns the shape instead: one card the
 * wish's filter matches, worth more in hand than the wish itself.
 *
 * A play permission is worth nothing unless the posed card can be PLAYED this
 * turn, after the wish is paid for (the permission ends at cleanup, CR 514.2).
 * The position gives the holder two spare lands of the wish's own colours
 * beyond its cost, so a sideboard card of another colour (the black card a
 * bring-to-hand wish is posed against) gives the permission nothing to play,
 * and passing wins. A play permission is posed against a colourless card that
 * those spare lands can cast, whatever the wish's colours.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import { handCardMatchesFilter } from "../alternativeCost";
import { tryGetCardByName } from "../../cards";
import type { CardDefinition, EffectCardFilter } from "../../cards/types";

/** Cards a bring-to-hand wish is posed against, strongest first; the first
 *  its filter matches (any, for a filterless wish) is the one the sideboard
 *  holds. */
const OUTSIDE_GAME_CANDIDATES = ["Mind Twist", "Craw Wurm"] as const;

/** Cards a play permission is posed against: colourless, mana value 2, so the
 *  holder's two spare lands cast it the turn the permission is granted. */
const OUTSIDE_GAME_PLAY_CANDIDATES = ["Mind Stone"] as const;

/** What the controller's outside-the-game Op at any depth asks of the pool:
 *  a card brought to hand (`bringFromOutsideGame`, with its filter or `null`
 *  for a filterless one) or a card played from there
 *  (`grantOutsideGamePlays`, which names no card: any card of the pool may be
 *  played); `undefined` when the script has neither. */
type OutsideGameAsk =
    | { readonly kind: "bring"; readonly filter: EffectCardFilter | null }
    | { readonly kind: "play" };

function outsideGameAsk(node: unknown): OutsideGameAsk | undefined {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const child = node[i];
            const found = outsideGameAsk(child);
            if (found !== undefined) return found;
        }
        return undefined;
    }
    if (node === null || typeof node !== "object") return undefined;
    const rec = node as Record<string, unknown>;
    if (rec.op === "bringFromOutsideGame" && rec.player === "controller")
        return {
            kind: "bring",
            filter: (rec.filter as EffectCardFilter | undefined) ?? null,
        };
    if (rec.op === "grantOutsideGamePlays" && rec.player === "controller")
        return { kind: "play" };
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++) {
        const child = childList[i];
        const found = outsideGameAsk(child);
        if (found !== undefined) return found;
    }
    return undefined;
}

/** The card the position puts in the holder's sideboard for a card whose
 *  script brings one in from outside the game, or none. */
export function outsideGamePose(
    def: CardDefinition
): { name: string; owner: "me" }[] {
    const ask = outsideGameAsk(def.effects ?? []);
    if (ask === undefined) return [];
    const filter = ask.kind === "bring" ? ask.filter : null;
    const candidates: readonly string[] =
        ask.kind === "bring"
            ? OUTSIDE_GAME_CANDIDATES
            : OUTSIDE_GAME_PLAY_CANDIDATES;
    for (let i = 0; i < candidates.length; i++) {
        const name = candidates[i]!;
        const candidate = tryGetCardByName(name);
        if (
            !candidate ||
            (filter && !handCardMatchesFilter({ card: candidate }, filter))
        )
            continue;
        return [{ name, owner: "me" }];
    }
    return [];
}
