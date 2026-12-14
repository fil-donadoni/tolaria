/**
 * Trigger head: "whenever [you / an opponent / a player] mills a <type> card"
 * and "whenever one or more <type> cards are milled" (CR 701.17a — a player
 * mills by putting cards from the top of their OWN library into their own
 * graveyard, so the miller is the milled card's owner).
 *
 * The miller reads as the card-milled head's scope (the engine's
 * `PermanentScope` names, read against the owner: "you" → `yours`, "an
 * opponent" → `opponents`, "a player" → `any`); the passive form names no
 * miller and is `any`. The card noun is ONE card-type word, bare ("a creature
 * card") or negated ("a nonland card"), or nothing ("a card") — the card types
 * are the only characteristic the `CARD_MILLED` event snapshots, so any other
 * narrowing ("legendary", "a red card") refuses the phrase rather than being
 * dropped. "one or more" fires once per batch (CR 603.2c).
 */

import type { CardType } from "../../../cards/types";
import { CARD_TYPE_ADJECTIVES } from "./cost";
import type { TriggerHeadIR } from "./triggerHead";

type CardMilledHeadIR = Extract<
    TriggerHeadIR,
    { readonly kind: "card-milled" }
>;

/** CR 109.5 — the miller words, relative to the ability's controller. */
const MILLERS: ReadonlyMap<string, CardMilledHeadIR["scope"]> = new Map([
    ["you mill", "yours"],
    ["an opponent mills", "opponents"],
    ["a player mills", "any"],
]);

/** "whenever <miller> (a <noun> card | one or more <noun> cards)". */
const ACTIVE =
    /^whenever (you mill|an opponent mills|a player mills) (?:a|an|(one or more)) (?:(\S+) )?cards?$/;

/** "whenever one or more <noun> cards are milled". */
const PASSIVE = /^whenever one or more (?:(\S+) )?cards are milled$/;

/** The type filter one noun word names, `{}` for none, `null` for a word
 *  outside the card types. */
function typeFilter(
    word: string | undefined
): CardMilledHeadIR["filter"] | null | undefined {
    if (word === undefined) return undefined;
    const negated = word.startsWith("non");
    const type: CardType | undefined = CARD_TYPE_ADJECTIVES.get(
        negated ? word.slice("non".length) : word
    );
    if (type === undefined) return null;
    return negated ? { excludeTypes: [type] } : { types: [type] };
}

function head(
    scope: CardMilledHeadIR["scope"],
    word: string | undefined,
    oneOrMore: boolean
): CardMilledHeadIR | null {
    const filter = typeFilter(word);
    if (filter === null) return null;
    return {
        kind: "card-milled",
        scope,
        ...(filter !== undefined ? { filter } : {}),
        ...(oneOrMore ? { oncePerEventBatch: true as const } : {}),
    };
}

/** The card-milled head the span spells, or `null`. */
export function matchCardMilledHead(span: string): CardMilledHeadIR | null {
    const lower = span.toLowerCase();
    const active = ACTIVE.exec(lower);
    if (active !== null) {
        const oneOrMore = active[2] !== undefined;
        // CR 603.2c — "a card" is singular, "one or more cards" plural.
        if (lower.endsWith(" cards") !== oneOrMore) return null;
        // CR 603.2c — "a player mills one or more" is one occurrence per
        // player who milled; a batch fold would fire once for both players'
        // mills, so only a one-player miller takes "one or more".
        if (oneOrMore && active[1] === "a player mills") return null;
        return head(MILLERS.get(active[1]!)!, active[3], oneOrMore);
    }
    const passive = PASSIVE.exec(lower);
    if (passive !== null) return head("any", passive[1], true);
    return null;
}
