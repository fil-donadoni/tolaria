// The opening hand as a Playbook question's candidates (ADR 0187, issue
// #12022): keep, mulligan, and each way of bottoming — written by card NAME,
// never by instance id, so an entry judged on one game's hand is found again
// on another game's identical hand.
//
// THE SPOT. What the Bot's seat decides at the mulligan (CR 103.5, the London
// mulligan): its hand, its decklist, whether it is on the play (CR 103.1),
// how many mulligans it has taken, and how many cards it must put on the
// bottom — 0 while it declares keep or mulligan, N once it has kept after N
// mulligans.
//
// THE CANDIDATES. At the declaration: keep, then mulligan — the order
// `enumerateMoves` offers the window in, so a key is the `moveKey` of the
// real Move. At the bottoming: every distinct multiset of N card names out of
// the hand, names sorted inside each, the multisets in lexicographic order:
// two Forests in hand are one way of bottoming a Forest, never two.
//
// THE POSITION (`mulliganPosition`): the hand as the seat's `hand` cards, by
// name; the deck as its Deck Knowledge, and the other seat's list beside it
// where the level grants it (ADR 0192, Amendment VI — what its `opp` Deck
// Needs are read from); play or draw as `activePlayer` (CR 103.1); the
// mulligans taken as `mulligansTaken` (left out at none); the rest of the
// deck counted in the library.
//
// A LEAF: it imports types only, so the page can recompute the keys a reply
// must carry without bundling the engine (`brain.ts`), and a script can deal
// a position without it (`playbook:synthetic plan --deck`, issue #12023).

import type { ScenarioCard, ScenarioSpec } from "../../../debugScenarioSpec";
import type { VerdictCandidate } from "../verdicts/types";
import type { PlaybookPosition } from "./types";

/** One seat's opening-hand decision, by name. */
export type MulliganSpot = {
    /** The hand's card names, in hand order. */
    hand: string[];
    /** The seat's decklist, by name (one entry per copy); empty when unknown. */
    deck: string[];
    /** The other seat's decklist, by name (one entry per copy), where the
     *  level grants it (issue #3610); absent otherwise. */
    opponentDeck?: string[];
    /** CR 103.1 — the seat takes the first turn. */
    onThePlay: boolean;
    /** CR 103.5 — cards the seat must put on the bottom now; 0 while it
     *  declares keep or mulligan. */
    bottomCount: number;
    /** CR 103.5 — mulligans the seat has already taken. */
    mulligansTaken: number;
};

/** A candidate of the mulligan question. */
export type MulliganCandidate =
    | { kind: "mulligan"; decision: "keep" | "mull" }
    | {
          kind: "mulligan-bottom";
          /** The names put on the bottom, sorted. */
          cards: string[];
      };

/** The candidates of `spot`, in question order. */
export function mulliganCandidates(
    spot: Pick<MulliganSpot, "hand" | "bottomCount">
): MulliganCandidate[] {
    if (spot.bottomCount <= 0) {
        return [
            { kind: "mulligan", decision: "keep" },
            { kind: "mulligan", decision: "mull" },
        ];
    }
    return nameMultisets(spot.hand, spot.bottomCount).map((cards) => ({
        kind: "mulligan-bottom",
        cards,
    }));
}

/** Every distinct multiset of `size` names out of `names`, each sorted,
 *  in lexicographic order. One multiset of all of them when `size` reaches
 *  the hand's size. */
function nameMultisets(names: readonly string[], size: number): string[][] {
    const counts = new Map<string, number>();
    for (let n = 0; n < names.length; n++) {
        counts.set(names[n], (counts.get(names[n]) ?? 0) + 1);
    }
    const distinct = [...counts.keys()].sort();
    const want = Math.min(size, names.length);
    const out: string[][] = [];
    const picked: string[] = [];
    const walk = (from: number, left: number) => {
        if (left === 0) {
            out.push(picked.slice());
            return;
        }
        for (let d = from; d < distinct.length; d++) {
            const name = distinct[d];
            const have = counts.get(name) ?? 0;
            for (let take = 1; take <= Math.min(have, left); take++) {
                for (let t = 0; t < take; t++) picked.push(name);
                walk(d + 1, left - take);
                picked.length -= take;
            }
        }
    };
    walk(0, want);
    return out.sort(compareNameLists);
}

function compareNameLists(a: string[], b: string[]): number {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] < b[i]) return -1;
        if (a[i] > b[i]) return 1;
    }
    return a.length - b.length;
}

/** A candidate's key: its JSON, fields in a fixed order — for keep and
 *  mulligan, exactly `moveKey` of the real Move. */
export function mulliganCandidateKey(candidate: MulliganCandidate): string {
    return candidate.kind === "mulligan"
        ? JSON.stringify({ kind: candidate.kind, decision: candidate.decision })
        : JSON.stringify({ kind: candidate.kind, cards: candidate.cards });
}

/** The candidate a key names, or `null` for a key that is not one. */
export function mulliganCandidateOfKey(key: string): MulliganCandidate | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(key);
    } catch {
        return null;
    }
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    const fields = Object.keys(record).length;
    if (
        record.kind === "mulligan" &&
        fields === 2 &&
        (record.decision === "keep" || record.decision === "mull")
    ) {
        return { kind: "mulligan", decision: record.decision };
    }
    if (
        record.kind === "mulligan-bottom" &&
        fields === 2 &&
        Array.isArray(record.cards) &&
        record.cards.every((name) => typeof name === "string")
    ) {
        return { kind: "mulligan-bottom", cards: record.cards as string[] };
    }
    return null;
}

/** The sentence a candidate reads as (`VerdictCandidate.description`). */
export function describeMulliganCandidate(
    candidate: MulliganCandidate
): string {
    if (candidate.kind === "mulligan") {
        return candidate.decision === "keep" ? "Keep" : "Mulligan";
    }
    return `Bottom ${candidate.cards.join(", ")}`;
}

/** The instance ids a bottoming by name selects out of `hand`: per name, the
 *  first copies in hand order. `null` when the hand holds too few copies of a
 *  name — the candidate is not this hand's. */
export function mulliganBottomIds(
    hand: readonly { id: string; name: string }[],
    names: readonly string[]
): string[] | null {
    const used = new Set<string>();
    const out: string[] = [];
    for (let n = 0; n < names.length; n++) {
        const name = names[n];
        const card = hand.find((c) => c.name === name && !used.has(c.id));
        if (!card) return null;
        used.add(card.id);
        out.push(card.id);
    }
    return out;
}

/** The spot as a Playbook position, by name and seat. */
export function mulliganPosition(spot: MulliganSpot): PlaybookPosition {
    const cards: ScenarioCard[] = spot.hand.map((name) => ({
        name,
        owner: "me",
        zone: "hand",
    }));
    const spec: ScenarioSpec = {
        cards,
        landCount: 0,
        libraryCount: Math.max(0, spot.deck.length - spot.hand.length),
        activePlayer: spot.onThePlay ? "me" : "opp",
        ...(spot.mulligansTaken > 0
            ? { mulligansTaken: { me: spot.mulligansTaken } }
            : {}),
    };
    const deckKnowledge: NonNullable<PlaybookPosition["deckKnowledge"]> = [];
    if (spot.deck.length > 0) {
        deckKnowledge.push({ seat: "me", cards: spot.deck.slice() });
    }
    if (spot.opponentDeck?.length) {
        deckKnowledge.push({ seat: "opp", cards: spot.opponentDeck.slice() });
    }
    return {
        spec,
        seat: "me",
        ...(deckKnowledge.length > 0 ? { deckKnowledge } : {}),
    };
}

/** The spot's candidates as an entry records them. */
export function mulliganVerdictCandidates(
    spot: MulliganSpot
): VerdictCandidate[] {
    return mulliganCandidates(spot).map((candidate) => ({
        key: mulliganCandidateKey(candidate),
        description: describeMulliganCandidate(candidate),
    }));
}
