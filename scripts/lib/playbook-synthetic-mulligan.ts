// `bun run playbook:synthetic plan --deck <id>` — a round of opening hands
// (issue #12023): hands dealt from ONE named deck's
// list, each written as a mulligan position (`mulliganPosition`) with its
// candidates, for the model to rule with that deck's Deck Primer.
//
// WITHOUT A PRIMER, OVER SEVERAL DECKS (issue #13542). `--primer` left out,
// the hands read the approved `mulligan` Guideline alone (`judge
// --guidance`); `--deck a,b` or `--deck all` deals every named deck its own
// round. A Deck Primer is one deck's, so it is refused over several.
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
// in the order the position writes it and each card from its definition, as
// the Bot's view does (`mulliganCardFieldsOf`). The report compares the
// model's answer with it, as it compares a game's with the Bot's.
//
// THE BOTTOMING READING (`playbook:synthetic bottoming`, issue #13676). A
// judged round read back: how often a bottoming rule names a candidate the
// Verdict names, and how the rest differ from it (lands or spells, more or
// fewer lands). Aggregates only: the positions stay in the run directory.
//
// A HOLE ROUND. No entry of the mulligan kinds exists before the first such
// round, so it is aimed at them as a hole round is (ADR 0187 Amendment IV):
// `lower` admits an answer by its kind, outside the Judge gate's classes.

import { tryGetDefinition } from "../../convex/cards/registry";
import { isLandDefinition } from "../../convex/gre/constants";
import {
    mulliganCandidateKey,
    mulliganCandidateOfKey,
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
import { mulliganCardFieldsOf } from "../../src/lib/ai/mulligan-bottoms";
import { seededStream } from "./playbook-synthetic";
import { ALL_DECKS } from "./playbook-synthetic-args";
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

/** What the present rule reads of a hand card, by name. */
export type MulliganCardReader = (
    name: string
) => Omit<MulliganHandCard, "id" | "name">;

/** The present rule's move on `spot`, as an index into its candidates,
 *  reading each card through `cardOf`. */
export function presentRulePickIndex(
    spot: MulliganSpot,
    cardOf: MulliganCardReader
): number {
    const hand: MulliganHandCard[] = spot.hand.map((name, i) => ({
        id: `hand-${i}`,
        name,
        ...cardOf(name),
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

/** Each card of `cards` read from its definition, as the Bot's view reads a
 *  hand card (`mulliganCardFieldsOf`): the land flag, colours, mana cost and
 *  produced colours. A name it does not hold reads as a colourless spell. */
export function mulliganCardReaderOf(
    cards: readonly { cardId: string; cardName: string }[]
): MulliganCardReader {
    const byName = new Map(cards.map((c) => [c.cardName, c.cardId]));
    return (name) => {
        const id = byName.get(name);
        const def = id ? tryGetDefinition(id) : undefined;
        if (!def) return { isLand: false, colors: [], producedColors: [] };
        const isLand = isLandDefinition(def);
        return { isLand, ...mulliganCardFieldsOf(def, isLand) };
    };
}

/** `cardOf` with colours and costs left out: the bottoming then decides by
 *  the land count and hand order alone. */
export function colourBlindReader(
    cardOf: MulliganCardReader
): MulliganCardReader {
    return (name) => ({
        isLand: cardOf(name).isLand,
        colors: [],
        producedColors: [],
    });
}

// ── The bottoming's agreement with a round's Verdicts ────────────────────────

/** How a bottoming the Verdict does not name differs from it. */
export const BOTTOMING_DISAGREEMENTS = [
    "same land count, wrong spells",
    "more lands bottomed",
    "same land count, wrong lands",
    "wrong lands and wrong spells",
    "fewer lands bottomed",
] as const;

export type BottomingDisagreement = (typeof BOTTOMING_DISAGREEMENTS)[number];

/** A rule's agreement with the bottoming Verdicts of a round. */
export type BottomingReading = {
    positions: number;
    agree: number;
    split: Record<BottomingDisagreement, number>;
};

/** The spot of a dealt bottoming position (a seven, one card on the bottom
 *  per mulligan taken), or `null` for a declaration or a played game's
 *  position. */
export function bottomingSpotOf(
    position: Pick<SyntheticPosition, "spec" | "deckKnowledge" | "gameSource">
): MulliganSpot | null {
    if (position.gameSource !== "dealt") return null;
    const mulligansTaken = position.spec.mulligansTaken?.me ?? 0;
    if (mulligansTaken <= 0) return null;
    return {
        hand: position.spec.cards
            .filter((c) => c.owner === "me" && c.zone === "hand")
            .map((c) => c.name),
        deck: position.deckKnowledge.find((k) => k.seat === "me")?.cards ?? [],
        onThePlay: position.spec.activePlayer === "me",
        bottomCount: mulligansTaken,
        mulligansTaken,
    };
}

/** How the bottoming `pick` differs from the bottoming `verdict`. */
function bottomingDisagreement(
    pick: string[],
    verdict: string[],
    isLand: (name: string) => boolean
): BottomingDisagreement {
    const lands = (cards: string[]) => cards.filter(isLand).sort();
    const spells = (cards: string[]) => cards.filter((c) => !isLand(c)).sort();
    const pickLands = lands(pick);
    const verdictLands = lands(verdict);
    if (pickLands.length > verdictLands.length) return "more lands bottomed";
    if (pickLands.length < verdictLands.length) return "fewer lands bottomed";
    const sameLands = pickLands.join("\n") === verdictLands.join("\n");
    const sameSpells = spells(pick).join("\n") === spells(verdict).join("\n");
    if (sameLands) return "same land count, wrong spells";
    if (sameSpells) return "same land count, wrong lands";
    return "wrong lands and wrong spells";
}

/** The agreement of a bottoming rule with a round's Verdicts: over every
 *  judged bottoming position, the positions where `pick` names a candidate
 *  the Verdict names, and the rest split by how the rule's bottoming differs
 *  from the Verdict's first candidate. */
export function bottomingReading(
    rows: readonly {
        position: SyntheticPosition;
        answer?: { verdictIndexes: number[] };
    }[],
    pick: (spot: MulliganSpot, position: SyntheticPosition) => number,
    isLand: (name: string) => boolean
): BottomingReading {
    const reading: BottomingReading = {
        positions: 0,
        agree: 0,
        split: Object.fromEntries(
            BOTTOMING_DISAGREEMENTS.map((k) => [k, 0])
        ) as Record<BottomingDisagreement, number>,
    };
    for (const { position, answer } of rows) {
        const spot = bottomingSpotOf(position);
        const verdicts = answer?.verdictIndexes ?? [];
        if (!spot || verdicts.length === 0) continue;
        reading.positions++;
        const index = pick(spot, position);
        if (verdicts.includes(index)) {
            reading.agree++;
            continue;
        }
        const cardsOf = (i: number) => {
            const c = mulliganCandidateOfKey(position.candidates[i]?.key ?? "");
            return c?.kind === "mulligan-bottom" ? c.cards : [];
        };
        reading.split[
            bottomingDisagreement(cardsOf(index), cardsOf(verdicts[0]), isLand)
        ]++;
    }
    return reading;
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
         *  the deck's card definitions). */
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
    const cardOf = mulliganCardReaderOf(deck.cards);
    const botPick =
        options.botPick ?? ((spot) => presentRulePickIndex(spot, cardOf));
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

/** The decks `--deck <spec>` names, sorted by id: one id, a comma list, or
 *  `all` of `decks` (the population). An id outside it is refused by name,
 *  and so is a spec that names none. */
export function openingHandDecks(
    decks: readonly SeatedDeck[],
    spec: string
): SeatedDeck[] {
    const sorted = [...decks].sort((a, b) => (a.id < b.id ? -1 : 1));
    if (spec === ALL_DECKS) return sorted;
    const ids = new Set(
        spec
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean)
    );
    if (ids.size === 0) {
        throw new Error(`--deck "${spec}" names no deck`);
    }
    for (const id of ids) {
        if (!decks.some((d) => d.id === id)) {
            throw new Error(
                `--deck ${id} is not a deck of the population (one of ${sorted
                    .map((d) => d.id)
                    .join(", ")})`
            );
        }
    }
    return sorted.filter((d) => ids.has(d.id));
}

/** A round over several decks, and what each deck gave it. */
export type MulliganRounds = MulliganRound & {
    perDeck: { deck: string; positions: number }[];
};

/** An opening-hand round over `decks` (issue #13542): each deck dealt as it
 *  would be alone ({@link planMulliganRound}, the same seed — a hand's id
 *  names its deck, so no two decks share one), the windows summed. */
export function planMulliganRounds(
    decks: readonly SeatedDeck[],
    options: Parameters<typeof planMulliganRound>[1]
): MulliganRounds {
    const out: MulliganRounds = {
        positions: [],
        windows: [],
        examSkipped: 0,
        perDeck: [],
    };
    for (const deck of [...decks].sort((a, b) => (a.id < b.id ? -1 : 1))) {
        const round = planMulliganRound(deck, options);
        out.positions.push(...round.positions);
        out.examSkipped += round.examSkipped;
        out.perDeck.push({ deck: deck.id, positions: round.positions.length });
        for (const w of round.windows) {
            const row = out.windows.find(
                (x) => x.handSize === w.handSize && x.onThePlay === w.onThePlay
            );
            if (row) row.dealt += w.dealt;
            else out.windows.push({ ...w });
        }
    }
    return out;
}

/** The guidance map of a round (`verdicts:judge --guidance-map`'s format):
 *  every position reads the deck's own Primer, `primerPath`. */
export function mulliganGuidanceMap(
    positions: readonly Pick<SyntheticPosition, "positionId">[],
    primerPath: string
): Record<string, string> {
    return Object.fromEntries(positions.map((p) => [p.positionId, primerPath]));
}
