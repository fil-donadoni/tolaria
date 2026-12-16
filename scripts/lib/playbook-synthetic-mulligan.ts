// `bun run playbook:synthetic plan --deck <id>` — a round of opening hands
// (issue #12023): hands dealt from ONE named deck's
// list, each written as a mulligan position (`mulliganPosition`) with its
// candidates, for the model to rule with that deck's Deck Primer.
//
// THE DEAL. A hand is always seven cards (CR 103.5, the London mulligan: a
// player who mulligans draws a new seven). A hand SIZE below seven is the
// bottoming after `7 − size` mulligans: the seven dealt, `7 − size` of them
// to put on the bottom. Seven is the declaration: keep or mulligan. Each size
// is dealt on the play and on the draw (CR 103.1), `hands` distinct hands
// each — a hand dealt twice at one window is dealt again, never judged twice.
// The deal is a seeded shuffle: one seed, one round.
//
// THE SPLIT. A dealt hand has no game; its id (`dealtGameIdOf`) names the
// deck, the seed and the deal, and falls on a side of the Playbook / exam
// split like any game's (`playbookSideOfGame`). A hand whose id is on the
// exam side is never dealt into a round: the next deal takes its place.
//
// THE BOT'S MOVE. A dealt hand was never played, so `botPickIndex` is the
// move the present rule makes on it (`decidePriorityAction` at the
// declaration, `chooseMulliganBottoms` at the bottoming), reading the hand
// in the order the position writes it. The report compares the model's
// answer with it, as it compares a game's with the Bot's.
//
// A HOLE ROUND. No entry of the mulligan kinds exists before the first such
// round, so it is aimed at them as a hole round is (ADR 0187 Amendment IV):
// `lower` admits an answer by its kind, outside the Judge gate's classes.

import { tryGetDefinition } from "../../convex/cards/registry";
import { isLandDefinition } from "../../convex/gre/constants";
import {
    mulliganCandidateKey,
    mulliganCandidates,
    mulliganPosition,
    mulliganVerdictCandidates,
    type MulliganSpot,
} from "../../convex/gre/ai/playbook/mulliganCandidates";
import { playbookSideOfGame } from "../../convex/gre/ai/playbook/split";
import type { SyntheticPosition } from "../../convex/gre/ai/playbook/syntheticTypes";
import {
    chooseMulliganBottoms,
    decidePriorityAction,
    type BotView,
    type MulliganHandCard,
} from "../../src/lib/ai/brain";
import { seededStream } from "./playbook-synthetic";
import type { SeatedDeck } from "./playbook-synthetic-decks";

/** CR 103.5 — the hand every deal draws. */
export const OPENING_HAND_SIZE = 7;

/** The move kinds of an opening-hand round: `lower` admits by them. */
export const MULLIGAN_ROUND_KINDS = ["mulligan", "mulligan-bottom"] as const;

/** The Decision Class an opening hand is counted under. */
export const MULLIGAN_STRATUM = "mulligan";

/** The id of the `deal`-th hand dealt from `deckId` under `seed`. */
export function dealtGameIdOf(
    deckId: string,
    seed: number,
    deal: number
): string {
    return `dealt-${deckId}-${seed}-${deal}`;
}

/** The present rule's move on `spot`, as an index into its candidates. */
export function presentRulePickIndex(
    spot: MulliganSpot,
    isLand: (name: string) => boolean
): number {
    const hand: MulliganHandCard[] = spot.hand.map((name, i) => ({
        id: `hand-${i}`,
        name,
        isLand: isLand(name),
        colors: [],
        producedColors: [],
    }));
    const keys = mulliganCandidates(spot).map(mulliganCandidateKey);
    if (spot.bottomCount <= 0) {
        const action = decidePriorityAction({
            phase: "MULLIGAN",
            mulligansTaken: spot.mulligansTaken,
            mulliganHand: hand,
        } as BotView);
        const decision = action.kind === "mull" ? "mull" : "keep";
        return keys.indexOf(
            mulliganCandidateKey({ kind: "mulligan", decision })
        );
    }
    const ids = chooseMulliganBottoms(hand, spot.bottomCount);
    const names = ids
        .map((id) => hand.find((c) => c.id === id)?.name ?? "")
        .sort();
    return keys.indexOf(
        mulliganCandidateKey({ kind: "mulligan-bottom", cards: names })
    );
}

/** Whether a card name is a land, read from its definition. */
export function isLandByDefinition(
    deck: SeatedDeck
): (name: string) => boolean {
    const byName = new Map(deck.cards.map((c) => [c.cardName, c.cardId]));
    return (name) => {
        const id = byName.get(name);
        const def = id ? tryGetDefinition(id) : undefined;
        return def ? isLandDefinition(def) : false;
    };
}

/** One window of a round: a hand size, play or draw, and what it holds. */
export type MulliganWindowCount = {
    handSize: number;
    onThePlay: boolean;
    dealt: number;
};

export type MulliganRound = {
    positions: SyntheticPosition[];
    windows: MulliganWindowCount[];
    /** Deals whose id fell on the exam side, never dealt into the round. */
    examSkipped: number;
};

/** `count` cards of `names`, drawn by a partial seeded shuffle. */
function drawn(
    names: readonly string[],
    count: number,
    next: () => number
): string[] {
    const pile = names.slice();
    const out: string[] = [];
    for (let i = 0; i < count && pile.length > 0; i++) {
        const j = Math.floor(next() * pile.length);
        out.push(pile[j]);
        pile[j] = pile[pile.length - 1];
        pile.pop();
    }
    return out;
}

/** A round of opening hands for `deck`: per hand size (largest first), on
 *  the play then on the draw, `hands` distinct hands — fewer when the deck
 *  cannot deal that many in `hands × 50` deals. Deterministic for a seed. */
export function planMulliganRound(
    deck: SeatedDeck,
    options: {
        hands: number;
        handSizes: readonly number[];
        seed: number;
        /** The present rule's move (default: `presentRulePickIndex` reading
         *  lands off the deck's card definitions). */
        botPick?: (spot: MulliganSpot) => number;
    }
): MulliganRound {
    const names = deck.cards.map((c) => c.cardName).sort();
    if (names.length < OPENING_HAND_SIZE) {
        throw new Error(
            `${deck.id} holds ${names.length} cards: an opening hand is ${OPENING_HAND_SIZE}`
        );
    }
    const sizes = [...new Set(options.handSizes)].sort((a, b) => b - a);
    for (const size of sizes) {
        if (!Number.isInteger(size) || size < 1 || size > OPENING_HAND_SIZE) {
            throw new Error(
                `hand size ${size}: one of 1 to ${OPENING_HAND_SIZE}`
            );
        }
    }
    const isLand = isLandByDefinition(deck);
    const botPick =
        options.botPick ?? ((spot) => presentRulePickIndex(spot, isLand));
    const next = seededStream(options.seed);
    const positions: SyntheticPosition[] = [];
    const windows: MulliganWindowCount[] = [];
    let deal = 0;
    let examSkipped = 0;
    for (const size of sizes) {
        for (const onThePlay of [true, false]) {
            const seen = new Set<string>();
            let dealt = 0;
            for (
                let tries = 0;
                dealt < options.hands && tries < options.hands * 50;
                tries++
            ) {
                const gameId = dealtGameIdOf(deck.id, options.seed, deal++);
                const hand = drawn(names, OPENING_HAND_SIZE, next).sort();
                if (playbookSideOfGame(gameId) !== "playbook") {
                    examSkipped++;
                    continue;
                }
                const handKey = hand.join("\n");
                if (seen.has(handKey)) continue;
                seen.add(handKey);
                const spot: MulliganSpot = {
                    hand,
                    deck: names,
                    onThePlay,
                    bottomCount: OPENING_HAND_SIZE - size,
                    mulligansTaken: OPENING_HAND_SIZE - size,
                };
                const position = mulliganPosition(spot);
                positions.push({
                    positionId: `${gameId}#0`,
                    gameId,
                    seq: 0,
                    gameSource: "dealt",
                    pool: deck.pool,
                    deck: deck.id,
                    plan: deck.plan,
                    opponentDeck: "",
                    stratumClass: MULLIGAN_STRATUM,
                    botPickIndex: botPick(spot),
                    spec: position.spec,
                    deckKnowledge: position.deckKnowledge ?? [],
                    candidates: mulliganVerdictCandidates(spot),
                });
                dealt++;
            }
            windows.push({ handSize: size, onThePlay, dealt });
        }
    }
    return { positions, windows, examSkipped };
}

/** The guidance map of a round (`verdicts:judge --guidance-map`'s format):
 *  every position reads the deck's own Primer, `primerPath`. */
export function mulliganGuidanceMap(
    positions: readonly Pick<SyntheticPosition, "positionId">[],
    primerPath: string
): Record<string, string> {
    return Object.fromEntries(positions.map((p) => [p.positionId, primerPath]));
}
