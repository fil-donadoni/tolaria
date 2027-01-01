/**
 * Shared sub-grammar: A LIFE BIDDING AND ITS PAYOFF — Mages' Contest's "You
 * and target spell's controller bid life. You start the bidding with a bid of
 * 1. In turn order, each player may top the high bid. The bidding ends if the
 * high bid stands. The high bidder loses life equal to the high bid. If you
 * win the bidding, counter that spell." (the `bidLife` Op, issue #15477).
 *
 * Six sentences, one effect. Each is read as a `life-bidding` marker, and
 * `foldLifeBidding` folds the run into one `bidLife` frame before any other
 * sentence is assembled: "the bidding", "the high bid" and "that spell" have
 * no antecedent outside the run, so no marker is an effect alone.
 *
 * Fail-closed:
 *  - only the printed wording is read, sentence by sentence, in that order;
 *  - the bidders are "you and target spell's controller": "Each player may
 *    bid life" (Illicit Auction, Pain's Reward) opens with a chosen bid and
 *    pays off on the winner, which the Op does not bind yet;
 *  - the one payoff read is "If you win the bidding, counter that spell".
 */

import { ok, type RuleResult } from "../../rule";
import type { SentenceIR } from "./effectClause";

/** The opening sentence: the two bidders. */
const BIDDERS = "You and target spell's controller bid life";

/** "You start the bidding with a bid of N" — a printed opening bid. */
const OPENING_BID = /^You start the bidding with a bid of ([1-9]\d*)$/;

/** The rounds, the end condition and the loss, fixed by the procedure. */
const ROUNDS = "In turn order, each player may top the high bid";
const ENDS = "The bidding ends if the high bid stands";
const LOSS = "The high bidder loses life equal to the high bid";

/** The payoff of a win. */
const PAYOFF = "If you win the bidding, counter that spell";

/** The run's sentences, in the order the fold requires them. */
export type LifeBiddingStep =
    | "bidders"
    | "opening-bid"
    | "rounds"
    | "ends"
    | "loss"
    | "payoff";

const ORDER: readonly LifeBiddingStep[] = [
    "bidders",
    "opening-bid",
    "rounds",
    "ends",
    "loss",
    "payoff",
];

/**
 * One sentence of the run, or `null` when the span is not one (the caller then
 * asks the rest of the sentence grammar).
 */
export function readLifeBiddingSentence(
    span: string
): RuleResult<SentenceIR> | null {
    if (span === BIDDERS) return marker("bidders");
    if (span === ROUNDS) return marker("rounds");
    if (span === ENDS) return marker("ends");
    if (span === LOSS) return marker("loss");
    if (span === PAYOFF) return marker("payoff");
    const opening = span.match(OPENING_BID);
    if (opening !== null)
        return ok({
            role: "life-bidding" as const,
            step: "opening-bid" as const,
            openingBid: Number(opening[1]),
        });
    return null;
}

function marker(step: LifeBiddingStep): RuleResult<SentenceIR> {
    return ok({ role: "life-bidding" as const, step });
}

/**
 * Fold the run into one `bidLife` frame; every other sentence passes through
 * untouched. A marker out of order, a run cut short, or a marker with no run
 * is a reason to refuse the line.
 */
export function foldLifeBidding(
    sentences: readonly SentenceIR[]
): readonly SentenceIR[] | string {
    const out: SentenceIR[] = [];
    for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i]!;
        if (sentence.role !== "life-bidding") {
            out.push(sentence);
            continue;
        }
        let openingBid: number | undefined;
        for (let k = 0; k < ORDER.length; k++) {
            const step = sentences[i + k];
            if (step?.role !== "life-bidding" || step.step !== ORDER[k])
                return "a life bidding prints its six sentences in order: the bidders, the opening bid, the rounds, the end, the loss and the payoff";
            if (step.openingBid !== undefined) openingBid = step.openingBid;
        }
        i += ORDER.length - 1;
        out.push({
            role: "effect",
            effect: {
                frames: [
                    {
                        frame: "bidLife" as const,
                        spell: {
                            kind: "target" as const,
                            requirement: { type: "spell", count: 1 },
                        },
                        openingBid: openingBid!,
                    },
                ],
            },
        });
    }
    return out;
}
