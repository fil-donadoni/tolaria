/**
 * Shared sub-grammar: THE CARDS THAT REMAIN EXILED — "At the beginning of the
 * next end step, if any of those cards remain exiled, put them into your
 * graveyard, then create <a token> for each card put into your graveyard this
 * way" (CR 603.7a + CR 603.7c).
 *
 * The sentence behind an impulse grant of several cards ("You may play those
 * cards this turn."): a delayed triggered ability the resolving spell creates,
 * acting at the next end step on the cards of that exile still there. A card
 * played or cast left exile and is no longer one of "those cards" (CR 400.7).
 * "those cards" points at the exile before it, so alone the sentence names
 * nothing: `assembleSentences` folds it onto the chain whose one library-top
 * exile the grant read, and refuses it anywhere else.
 *
 * Read: the route into your graveyard, then one token per card the route put
 * there. The neighbours the corpus prints stay unread — "put them on the
 * bottom of your library in any order" (an ordering choice), "return them to
 * their owners' graveyards" (an exile of other players' cards) — and so does
 * the bare route, which no card prints.
 */

import { fail, ok, type RuleResult } from "../../rule";
import type { ParseContext } from "../../types";
import { createTokenRule, type TokenIR } from "./tokenSpec";

export interface RemainExiledIR {
    /** The printed sentence: the delayed ability's text (CR 603.7a). */
    readonly printed: string;
    /** CR 111.3 — the token created for each card put into the graveyard;
     *  its abilities may come from the sentence after it ("Those tokens
     *  have …"). */
    readonly perCard: TokenIR;
    /** The printed "Those tokens have …" sentence folded onto it, part of
     *  the delayed ability's text. */
    readonly followUp?: string;
}

const REMAIN_EXILED =
    /^At the beginning of the next end step, if any of those cards remain exiled, put them into your graveyard, then create (.+) for each card put into your graveyard this way$/;

/** CR 603.7a — the delayed sentence, or `null` when the span is not one. */
export function readRemainExiledSentence(
    span: string,
    ctx: ParseContext
): RuleResult<RemainExiledIR> | null {
    const match = span.match(REMAIN_EXILED);
    if (match === null) return null;
    const created = createTokenRule.run(`Create ${match[1]!}`, ctx);
    if (!created.ok) return fail(created.reason, span);
    const creation = created.value;
    // "a <token> for each card": exactly one token per card.
    if (
        !("token" in creation) ||
        creation.count.kind !== "fixed" ||
        creation.count.value !== 1 ||
        creation.tapped === true ||
        creation.tappedAndAttacking === true
    )
        return fail('"for each card" is read after one plain token only', span);
    return ok({ printed: `${span}.`, perCard: creation.token });
}
