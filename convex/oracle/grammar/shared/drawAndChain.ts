/**
 * Shared sub-grammar: A DRAW, AND ANOTHER EFFECT — "Draw a card and create a
 * Treasure token" (CR 121.1, CR 608.2c).
 *
 * CR 608.2c — a spell or ability is followed "in the order written", so
 * "<draw> and <clause>" is two effects in that order, exactly as
 * "<Draw>. <Clause>." is. The rule reads both halves with the SAME sentence
 * grammar a full stop would introduce and folds them into one `inOrder` frame.
 *
 * Fail-closed: only a draw of "a card" or a counted number of cards opens
 * the connector; a half that is not an effect, or a tail that points back at
 * the cards drawn ("it", "them"), is a line we misread.
 */

import { fail, ok, type RuleResult } from "../../rule";
import type { SentenceIR } from "./effectClause";

const HEAD = /^(Draw (?:a card|(?:two|three|four|five|\d+) cards)) and (.+)$/;

/** A pronoun naming the drawn cards: the referent is not bound here. */
const POINTS_BACK = /\b(?:it|its|them|they|their|those cards|that card)\b/i;

export function readDrawAndChain(
    span: string,
    readSentence: (sentence: string) => RuleResult<SentenceIR>
): RuleResult<SentenceIR> | null {
    const match = span.match(HEAD);
    if (match === null) return null;
    if (POINTS_BACK.test(match[2]!))
        return fail(
            `"${match[2]}" points back at the cards drawn; the referent is not bound here`,
            span
        );
    const head = readSentence(match[1]!);
    if (!head.ok) return head;
    const tail = readSentence(match[2]![0]!.toUpperCase() + match[2]!.slice(1));
    if (!tail.ok) return tail;
    if (head.value.role !== "effect" || tail.value.role !== "effect")
        return fail('"draw … and" continues with an effect', span);
    return ok({
        role: "effect" as const,
        effect: {
            frames: [
                {
                    frame: "inOrder" as const,
                    effects: [head.value.effect, tail.value.effect],
                },
            ],
        },
    });
}
