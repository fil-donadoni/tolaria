/**
 * Shared sub-grammar: the EXILED-CARD OFFER — the two sentences behind a
 * tutor that exiled its find (CR 608.2c, CR 608.2g):
 *
 *  - "You may cast the exiled card without paying its mana cost[ if that
 *    spell's mana value is N or less]." — a cast during resolution, free
 *    (CR 118.9), of the card the chain before it exiled; the cap is a quality
 *    of the RESULTING spell (CR 406.3b). A spell-site kicked-family condition
 *    ("If this spell was bargained, …", CR 702.166b) may gate it, read by
 *    `kickedSentenceRule`.
 *  - "Put the exiled card into your hand if it wasn't cast this way." — the
 *    card the offer did not cast leaves exile for its owner's hand.
 *
 * Both point at the exile before them ("the exiled card"), so alone they name
 * nothing: `assembleSentences` folds them onto a frame chain whose search was
 * exiled, and refuses them anywhere else.
 */

import { fail, ok, type RuleResult } from "../../rule";
import { readNumberWord } from "./quantity";

export interface ExiledCardOfferIR {
    /** CR 406.3b — the resulting spell's mana value ceiling, when printed. */
    readonly manaValueAtMost?: number;
}

const OFFER =
    /^You may cast the exiled card without paying its mana cost(?: if that spell's mana value is (\S+) or less)?$/;

/** CR 400.7 — the uncast card's route to the hand. */
export const EXILED_CARD_TO_HAND =
    "Put the exiled card into your hand if it wasn't cast this way";

/** The offer sentence, or `null` when the span is not one. */
export function readExiledCardOffer(
    span: string
): RuleResult<ExiledCardOfferIR> | null {
    const match = span.match(OFFER);
    if (match === null) return null;
    if (match[1] === undefined) return ok({});
    const cap = readNumberWord(match[1]);
    if (cap === null) return fail(`"${match[1]}" is not a mana value`, span);
    return ok({ manaValueAtMost: cap });
}
