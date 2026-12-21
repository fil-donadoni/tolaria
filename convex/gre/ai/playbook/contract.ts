// The one question Tolaria asks the Playbook service, and the exact reference
// answer to it (ADR 0187): "this position, these candidate moves — which do
// the nearest entries support?".
//
// The REQUEST is numbers only, plus one word per candidate: the Generated
// Vector of the position and of the position after each candidate, sparse
// and named by column (`types.ts`), how many neighbours to read, and each
// candidate's move kind (`kinds`, contract 4). The service knows no Magic: a
// kind is a string it compares, never one it interprets.
//
// THE REFERENCE ANSWER is the definition of "alike" the owner chose on
// 2026-12-03 (ADR 0187 Amendment I, measured in
// `docs/research/playbook-engine-and-likeness.md`) — the one an engine that
// replaces the exact index must reproduce, and the one the contract fixture
// pins on both sides:
//
//   1. distance of an entry = L1 between the request's position vector and
//      the entry's, column by name, a missing column counting zero,
//      unweighted;
//   2. the `k` nearest UNITS (contract 6, ADR 0187 Amendment V, issue
//      #12172). An entry's unit is `playbookEntryUnit`: its game, a must-tier
//      entry's `must` position with every variant of it, or itself. A unit
//      is read once, by its nearest entry (ties by entry id ascending), and
//      the `k` nearest of those are the neighbours: one judgement is one
//      vote. (Read by entry, a `must` position and its three variants filled
//      four of the five neighbours with one judgement, and read as
//      agreement.)
//   3. a neighbour's right move is mapped onto today's candidates by
//      AFTER-STATES, never by move names, and by DIRECTION: the change its
//      right move made (after − position) against the change each request
//      candidate makes, by cosine distance (`changeCosineDistance`: two empty
//      changes are 0 apart, an empty and a non-empty one 2). The nearest
//      candidate is supported, ties to the lower index. A neighbour with
//      several right moves supports each one's candidate, once. (L1 here sent
//      every move that did not nearly coincide to the empty change — pass —
//      v1's flaw.)
//   4. each supporter VOTES 1 / (1 + distance), summed nearest first: a near
//      entry outweighs several far ones (v1 counted heads, and an entry asked
//      its own position lost to farther neighbours).
//
// The proposal is the candidate with the highest vote, then the lowest summed
// distance, then the lowest index; `null` when no entry is near.
//
//   0. THE KINDS GATE (contract 4, ADR 0187 Amendment III point 4, issue
//      #12049), read before step 1: the store's kinds are every move kind
//      its entries OFFERED — read off each entry's candidates' keys
//      (`moveKindOfKey`), never off its `decisionClass`, which is the class
//      of the right move and would hand over the answer (Amendment I). When
//      no kind of the request is one of them, the question is at a decision
//      the store never judged: nothing is read, every candidate's support is
//      empty, there is no proposal, and `uncovered` names the request's
//      kinds, sorted and distinct. Otherwise `uncovered` is `null`. A
//      neighbour's move would otherwise be mapped onto whichever candidate
//      points the same way — 25 of the first reading's 84 `must` reds
//      (issue #11347).
//
//   5. THE CONFIDENCE of the proposal (contract 3, issue #12048): each of its
//      supporters, nearest first, adds its vote times how well its right move
//      maps onto the candidate — `1 / (1 + distance) · (1 − moveDistance / 2)`
//      (`playbookSupportConfidence`), so a near entry whose move points the
//      same way adds about 1 and a far or crooked one about 0. `null` with no
//      proposal. It is a reading, not a probability: what it is worth is the
//      store's fitted curve (`./calibration`).
//
//   6. THE CURVE (contract 5): the answer carries the store's
//      fitted curve — its three coefficients and the `k` it was fitted at —
//      when the answerer holds one fitted on exactly these entries
//      (`playbookCurveOfStore`, `./calibration`) and the request reads the
//      same `k`; `null` otherwise. The asker reads the proposal's pull off it
//      (`playbookPull`): the coefficients are copied, never recomputed, so
//      the pull is computed on one side only, in one language.
//
//   7. THE POLICY (contract 7, PRD issue #13792, issue #13808): when the
//      answerer holds the Playbook Policy — the ranking model fitted on the
//      store's entries in the private repository, exported as plain trees
//      with the margin curve beside it (issue #13807) — and fitted on exactly
//      these entries (`playbookPolicyOfStore`, `./policyStore`), the answer
//      carries its reading too: every candidate's SCORE, the PROPOSAL (the
//      top score, ties to the lower index) and the margin CURVE's three
//      coefficients, copied. A candidate's row is the fit's: the position's
//      count of each model column, the count after the candidate, and the
//      change between them (`playbookPolicyRow`); its score is the trees'
//      leaves summed in order from 0 (`playbookPolicyScores`). The Policy
//      reads no entry, so `filter` and `k` leave it alone; an uncovered
//      question (point 0) carries none — the store never judged its kind —
//      and neither does an answerer with no Policy, or one fitted on another
//      store: `policy` is `null`, never an error. The likeness reading above
//      is answered beside it, unchanged.
//
// EXACT ON BOTH SIDES. Counts are whole numbers, so every L1, dot product and
// squared norm is an exact `f64` whatever the summation order while it stays
// below 2^53 (counts below about 2^26 — every count a board holds); the cosine
// is then one square root, one division and one subtraction, each correctly
// rounded in IEEE 754 — the same value in TypeScript and in Rust (the JSON
// spelling of a very small one may differ; both sides compare parsed
// values). The vote is a float sum and is summed in one order, nearest first.
// A Policy score is a float sum too, over the trees in their order: the same
// leaves in the same order are the same `f64` in TypeScript, Rust and Python.

import { canonicalJson } from "../verdicts/identity";
import type { PlaybookProposal } from "./consult";
import type { PlaybookSupport } from "./source";
import type { NamedVector, PlaybookEntry } from "./types";

/** The layout of a request and an answer, and the answer's definition.
 *  Bumped on any change of either: 2 = the direction mapping and the
 *  inverse-distance vote (ADR 0187 Amendment I); 3 = the proposal's
 *  confidence (ADR 0187 Amendment III, issue #12048); 4 = the kinds gate
 *  (Amendment III point 4, issue #12049); 5 = the store's curve
 *  (point 6); 6 = one vote per unit (point 2, ADR 0187 Amendment V, issue
 *  #12172); 7 = the Policy's reading (point 7, issue #13808). */
export const PLAYBOOK_CONTRACT_VERSION = 7;

/** The distance the reference reads positions by (unweighted L1). */
export const PLAYBOOK_REFERENCE_METRIC = "l1-unweighted";

/** One question to the Playbook. */
export type PlaybookRequest = {
    contract: typeof PLAYBOOK_CONTRACT_VERSION;
    metric: typeof PLAYBOOK_REFERENCE_METRIC;
    /** How many nearest entries are read. */
    k: number;
    /** The position, read for the deciding seat. */
    position: NamedVector;
    /** The position after each candidate move, in the asker's order. */
    candidates: NamedVector[];
    /** Each candidate's move kind (`Move["kind"]`), in the same order. */
    kinds: string[];
};

// One neighbour's support for one candidate: the leaf `./source`.
export type { PlaybookSupport } from "./source";

/** The store's fitted curve as an answer carries it (point 6): the
 *  coefficients of `./calibration`'s logistic curve and the `k` it was
 *  fitted at. */
export type PlaybookCurve = {
    k: number;
    intercept: number;
    slope: number;
    candidatesSlope: number;
};

/** One tree of the Policy, in the export's plain format
 *  (`experiments/policy/policy/trees.py`), LightGBM's numbering: per
 *  internal node `0..n-1` (node 0 the root) its split, per leaf its value. A
 *  child `c >= 0` is node `c`, `c < 0` the leaf `-c - 1`. A row goes left
 *  when its feature is `<= threshold`, or, for `missing_type` `Zero`, when
 *  the feature is zero and `default_left` holds. A tree with no split is its
 *  one leaf. */
export type PlaybookPolicyTree = {
    split_feature: number[];
    threshold: number[];
    default_left: boolean[];
    missing_type: ("None" | "Zero" | "NaN")[];
    left: number[];
    right: number[];
    leaf_value: number[];
};

/** The Policy's margin curve as an answer carries it (point 7):
 *  `p = σ(intercept + slope · margin + candidatesSlope · ln(n))`, the margin
 *  the top score less the second. */
export type PlaybookPolicyCurve = {
    intercept: number;
    slope: number;
    candidatesSlope: number;
};

/** A Policy the answerer holds, already checked against its store
 *  (`playbookPolicyOfStore`): the columns its trees read, once per family
 *  (position, candidate, change), the trees, and its margin curve. */
export type PlaybookPolicy = {
    columns: readonly string[];
    trees: readonly PlaybookPolicyTree[];
    curve: PlaybookPolicyCurve;
};

/** The Policy's reading of a request (point 7). */
export type PlaybookPolicyAnswer = {
    /** Per request candidate, in its order. */
    scores: number[];
    /** The top-scored candidate, ties to the lower index; `null` with no
     *  candidate. */
    proposal: number | null;
    curve: PlaybookPolicyCurve;
};

/** The answer to one request. */
export type PlaybookAnswer = {
    contract: typeof PLAYBOOK_CONTRACT_VERSION;
    /** Per request candidate, in its order: the neighbours supporting it,
     *  nearest first. */
    candidates: { index: number; support: PlaybookSupport[] }[];
    /** The candidate the neighbours propose, or `null`. */
    proposal: number | null;
    /** The proposal's confidence (`playbookSupportConfidence` over its
     *  support), `null` exactly when `proposal` is. */
    confidence: number | null;
    /** The request's kinds, sorted and distinct, when the store holds none
     *  of them (point 0): the question was not answered. `null` otherwise. */
    uncovered: string[] | null;
    /** The store's curve (point 6), or `null` when the answerer holds none
     *  fitted on its store, or one fitted at another `k`. */
    curve: PlaybookCurve | null;
    /** The Policy's reading (point 7), or `null` when the answerer holds
     *  none fitted on its store, or the question is uncovered. */
    policy: PlaybookPolicyAnswer | null;
};

/** The request for a position, its candidates' after-states and their
 *  move kinds. */
export function playbookRequestOf(
    position: NamedVector,
    candidates: readonly NamedVector[],
    k: number,
    kinds: readonly string[]
): PlaybookRequest {
    if (!Number.isInteger(k) || k < 1) {
        throw new Error(`playbook request: k must be a positive integer`);
    }
    if (kinds.length !== candidates.length) {
        throw new Error(
            `playbook request: ${kinds.length} kinds for ${candidates.length} candidates`
        );
    }
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        metric: PLAYBOOK_REFERENCE_METRIC,
        k,
        position,
        candidates: candidates.slice(),
        kinds: kinds.slice(),
    };
}

/** The move kind a candidate key names (`moveKey` is `JSON.stringify` of the
 *  move), or `null` when the key does not parse or names none. */
export function moveKindOfKey(key: string): string | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(key);
    } catch {
        return null;
    }
    if (typeof parsed !== "object" || parsed === null) return null;
    const kind = (parsed as { kind?: unknown }).kind;
    return typeof kind === "string" ? kind : null;
}

/** Each entry's offered kinds, read once per entry object. */
const ENTRY_KINDS = new WeakMap<PlaybookEntry, readonly string[]>();

/** The move kinds an entry OFFERED (point 0): its candidates' keys' kinds,
 *  whatever was right. Never its `decisionClass` (ADR 0187 Amendment I). */
export function playbookEntryKinds(entry: PlaybookEntry): readonly string[] {
    const known = ENTRY_KINDS.get(entry);
    if (known) return known;
    const kinds = new Set<string>();
    const candidates = entry.candidates ?? [];
    for (let i = 0; i < candidates.length; i++) {
        const kind = moveKindOfKey(candidates[i].key);
        if (kind !== null) kinds.add(kind);
    }
    const out = [...kinds].sort();
    ENTRY_KINDS.set(entry, out);
    return out;
}

/** Every move kind a store's entries offered. */
export function playbookStoreKinds(
    entries: readonly PlaybookEntry[]
): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i < entries.length; i++) {
        const kinds = playbookEntryKinds(entries[i]);
        for (let j = 0; j < kinds.length; j++) out.add(kinds[j]);
    }
    return out;
}

/** Point 0: the request's kinds, sorted and distinct, when the store holds
 *  none of them; `null` when it holds one. A request with no candidate holds
 *  no kind and is uncovered with `[]`. */
export function playbookUncoveredKinds(
    kinds: readonly string[],
    storeKinds: ReadonlySet<string>
): string[] | null {
    for (let i = 0; i < kinds.length; i++) {
        if (storeKinds.has(kinds[i])) return null;
    }
    return [...new Set(kinds)].sort();
}

/** What separates a must-tier variant's name from its entry's Verdict id
 *  (`registry:<label>`): `registry:<label> ~variant:<kind>`. */
export const MUST_VARIANT_SEPARATOR = " ~variant:";

/** The Verdict id of the `must` entry a must-tier entry was lowered from —
 *  itself, or the entry a variant was generated around. An entry and its
 *  variants are near-copies: they are one unit wherever a unit is read. */
export function mustTierUnitOf(verdictId: string): string {
    const at = verdictId.indexOf(MUST_VARIANT_SEPARATOR);
    return at < 0 ? verdictId : verdictId.slice(0, at);
}

/** The unit of an entry (point 2): its game (`game:<id>`) — two decisions a
 *  turn apart are near-copies; a must-tier entry's `must` position with
 *  every variant of it (`must:<Verdict id>`, issue #12050); or itself
 *  (`entry:<id>`). A unit votes once in an answer, and is left out whole
 *  when one of its entries is asked back (`./calibration`). Strings only:
 *  the service computes the same and knows no Magic. */
export function playbookEntryUnit(
    entry: Pick<PlaybookEntry, "id" | "verdictId" | "game" | "source">
): string {
    const gameId = entry.game?.gameId;
    if (gameId !== undefined && gameId.length > 0) return `game:${gameId}`;
    if (entry.source.kind === "must-tier") {
        return `must:${mustTierUnitOf(entry.verdictId)}`;
    }
    return `entry:${entry.id}`;
}

/** Point 2: the `k` nearest units of `entries` to `position`, each by its
 *  nearest entry, nearest first (distance, then entry id). */
export function playbookNearestUnits(
    position: NamedVector,
    entries: readonly PlaybookEntry[],
    k: number
): { entry: PlaybookEntry; distance: number }[] {
    const sorted = entries
        .map((entry) => ({
            entry,
            distance: namedL1(position, entry.vectors.position),
        }))
        .sort(
            (a, b) =>
                a.distance - b.distance ||
                (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0)
        );
    const seen = new Set<string>();
    const out: { entry: PlaybookEntry; distance: number }[] = [];
    for (let i = 0; i < sorted.length && out.length < k; i++) {
        const unit = playbookEntryUnit(sorted[i].entry);
        if (seen.has(unit)) continue;
        seen.add(unit);
        out.push(sorted[i]);
    }
    return out;
}

/** Point 3: the candidates of a question `entry` supports — each of its
 *  right moves mapped onto the candidate whose change (`changes`, after −
 *  position per candidate) points the same way, ties to the lower index —
 *  with the cosine distance of the mapping, once per candidate. */
export function playbookSupportedCandidates(
    entry: PlaybookEntry,
    changes: readonly NamedVector[]
): Map<number, number> {
    const best = new Map<number, number>();
    for (let r = 0; r < entry.rightIndexes.length; r++) {
        const right = entry.rightIndexes[r];
        const change = namedDifference(
            entry.vectors.candidates[right],
            entry.vectors.position
        );
        let at = -1;
        let atDistance = Infinity;
        for (let c = 0; c < changes.length; c++) {
            const d = changeCosineDistance(change, changes[c]);
            if (d < atDistance) {
                at = c;
                atDistance = d;
            }
        }
        if (at < 0) continue;
        const seen = best.get(at);
        if (seen === undefined || atDistance < seen) best.set(at, atDistance);
    }
    return best;
}

/** Σ |a − b| over every column either names. Both sorted by name. */
export function namedL1(a: NamedVector, b: NamedVector): number {
    let i = 0;
    let j = 0;
    let sum = 0;
    while (i < a.length || j < b.length) {
        const na = i < a.length ? a[i][0] : null;
        const nb = j < b.length ? b[j][0] : null;
        if (na !== null && (nb === null || na < nb)) {
            sum += Math.abs(a[i++][1]);
        } else if (nb !== null && (na === null || nb < na)) {
            sum += Math.abs(b[j++][1]);
        } else {
            sum += Math.abs(a[i++][1] - b[j++][1]);
        }
    }
    return sum;
}

/** The cosine distance between two changes, `1 − a·b / (|a| |b|)` by column
 *  name: 0 for the same direction, 2 for the opposite. Two empty changes are
 *  0 apart; an empty and a non-empty one are 2 apart, so "do nothing" is
 *  never nearer to a real move than another real move is. */
export function changeCosineDistance(a: NamedVector, b: NamedVector): number {
    let i = 0;
    let j = 0;
    let dot = 0;
    let aa = 0;
    let bb = 0;
    while (i < a.length || j < b.length) {
        const na = i < a.length ? a[i][0] : null;
        const nb = j < b.length ? b[j][0] : null;
        if (na !== null && (nb === null || na < nb)) {
            aa += a[i][1] * a[i][1];
            i++;
        } else if (nb !== null && (na === null || nb < na)) {
            bb += b[j][1] * b[j][1];
            j++;
        } else {
            dot += a[i][1] * b[j][1];
            aa += a[i][1] * a[i][1];
            bb += b[j][1] * b[j][1];
            i++;
            j++;
        }
    }
    if (aa === 0 && bb === 0) return 0;
    if (aa === 0 || bb === 0) return 2;
    return 1 - dot / Math.sqrt(aa * bb);
}

/** One supporter's vote: `1 / (1 + distance)`. */
export function playbookVote(distance: number): number {
    return 1 / (1 + distance);
}

/** How well a neighbour's right move maps onto the candidate it supports:
 *  `1 − moveDistance / 2`, 1 for the same direction, 0 for the opposite. */
export function playbookDirectionMatch(moveDistance: number): number {
    return 1 - moveDistance / 2;
}

/** The confidence of a proposal (point 5 of the reference): over its
 *  support, nearest first as the answer lists it, the sum of each
 *  supporter's vote times its direction match. 0 for no support. */
export function playbookSupportConfidence(
    support: readonly { distance: number; moveDistance: number }[]
): number {
    let confidence = 0;
    for (let s = 0; s < support.length; s++) {
        confidence +=
            playbookVote(support[s].distance) *
            playbookDirectionMatch(support[s].moveDistance);
    }
    return confidence;
}

/** `after − before`, by column name, zeros omitted, sorted by name. */
export function namedDifference(
    after: NamedVector,
    before: NamedVector
): NamedVector {
    const out: NamedVector = [];
    let i = 0;
    let j = 0;
    while (i < after.length || j < before.length) {
        const na = i < after.length ? after[i][0] : null;
        const nb = j < before.length ? before[j][0] : null;
        let name: string;
        let count: number;
        if (na !== null && (nb === null || na < nb)) {
            name = na;
            count = after[i++][1];
        } else if (nb !== null && (na === null || nb < na)) {
            name = nb;
            count = -before[j++][1];
        } else {
            name = na as string;
            count = after[i++][1] - before[j++][1];
        }
        if (count !== 0) out.push([name, count]);
    }
    return out;
}

/** Point 6: the curve an answer to `request` carries — `held`, copied field
 *  by field, when it was fitted at the request's `k`; else `null`. */
export function playbookServedCurve(
    request: Pick<PlaybookRequest, "k">,
    held: PlaybookCurve | null
): PlaybookCurve | null {
    if (held === null || held.k !== request.k) return null;
    return {
        k: held.k,
        intercept: held.intercept,
        slope: held.slope,
        candidatesSlope: held.candidatesSlope,
    };
}

/** Point 7: one candidate's row as the fit reads it — feature `c` the
 *  position's count of `columns[c]`, `n + c` the count after the candidate,
 *  `2n + c` the change between them (nonzero only) — as a map from feature
 *  to value. A column the model does not read is left out; one a vector
 *  does not name counts 0. (`experiments/policy/policy/features.py`.) */
export function playbookPolicyRow(
    index: ReadonlyMap<string, number>,
    position: NamedVector,
    after: NamedVector
): Map<number, number> {
    const n = index.size;
    const before = new Map<number, number>();
    for (let i = 0; i < position.length; i++) {
        const c = index.get(position[i][0]);
        if (c !== undefined) before.set(c, position[i][1]);
    }
    const next = new Map<number, number>();
    for (let i = 0; i < after.length; i++) {
        const c = index.get(after[i][0]);
        if (c !== undefined) next.set(c, after[i][1]);
    }
    const row = new Map<number, number>();
    before.forEach((v, c) => row.set(c, v));
    next.forEach((v, c) => row.set(n + c, v));
    const changed = new Set<number>([...before.keys(), ...next.keys()]);
    changed.forEach((c) => {
        const change = (next.get(c) ?? 0) - (before.get(c) ?? 0);
        if (change !== 0) row.set(2 * n + c, change);
    });
    return row;
}

/** LightGBM's `kZeroThreshold`: at or below it, a `Zero` split reads zero. */
const POLICY_ZERO_THRESHOLD = 1e-35;

/** The leaf value `row` reaches in `tree` (`trees.py`'s `Tree.leaf`). */
export function playbookPolicyLeaf(
    tree: PlaybookPolicyTree,
    row: ReadonlyMap<number, number>
): number {
    if (tree.split_feature.length === 0) return tree.leaf_value[0];
    let node = 0;
    while (node >= 0) {
        let value = row.get(tree.split_feature[node]) ?? 0;
        const missing = tree.missing_type[node];
        if (Number.isNaN(value) && missing !== "NaN") value = 0;
        const goLeft =
            (missing === "Zero" && Math.abs(value) <= POLICY_ZERO_THRESHOLD) ||
            (missing === "NaN" && Number.isNaN(value))
                ? tree.default_left[node]
                : value <= tree.threshold[node];
        node = goLeft ? tree.left[node] : tree.right[node];
    }
    return tree.leaf_value[-node - 1];
}

/** Point 7: each candidate's score — its leaves summed, the trees in order,
 *  from 0. */
export function playbookPolicyScores(
    policy: PlaybookPolicy,
    position: NamedVector,
    candidates: readonly NamedVector[]
): number[] {
    const index = new Map<string, number>();
    for (let c = 0; c < policy.columns.length; c++) {
        index.set(policy.columns[c], c);
    }
    return candidates.map((after) => {
        const row = playbookPolicyRow(index, position, after);
        let score = 0;
        for (let t = 0; t < policy.trees.length; t++) {
            score += playbookPolicyLeaf(policy.trees[t], row);
        }
        return score;
    });
}

/** The top score's candidate, ties to the lower index; `null` for none. */
export function playbookPolicyProposal(
    scores: readonly number[]
): number | null {
    let best: number | null = null;
    for (let c = 0; c < scores.length; c++) {
        if (best === null || scores[c] > scores[best]) best = c;
    }
    return best;
}

/** Point 7: the Policy's reading of a covered `request`, or `null` with no
 *  Policy. (An uncovered request carries none: `playbookReferenceAnswer`
 *  answers it before reading the Policy.) */
export function playbookPolicyAnswer(
    request: Pick<PlaybookRequest, "position" | "candidates">,
    policy: PlaybookPolicy | null
): PlaybookPolicyAnswer | null {
    if (policy === null) return null;
    const scores = playbookPolicyScores(
        policy,
        request.position,
        request.candidates
    );
    return {
        scores,
        proposal: playbookPolicyProposal(scores),
        curve: {
            intercept: policy.curve.intercept,
            slope: policy.curve.slope,
            candidatesSlope: policy.curve.candidatesSlope,
        },
    };
}

/** The exact reference answer to `request` over `entries`, carrying `curve`
 *  — the curve the answerer holds, already checked against `entries`
 *  (`playbookCurveOfStore`) — as point 6 says, and the reading of `policy`
 *  — the Policy it holds, checked the same way (`playbookPolicyOfStore`) —
 *  as point 7 says. */
export function playbookReferenceAnswer(
    request: PlaybookRequest,
    entries: readonly PlaybookEntry[],
    curve: PlaybookCurve | null = null,
    policy: PlaybookPolicy | null = null
): PlaybookAnswer {
    const served = playbookServedCurve(request, curve);
    const uncovered = playbookUncoveredKinds(
        request.kinds,
        playbookStoreKinds(entries)
    );
    if (uncovered !== null) {
        return {
            contract: PLAYBOOK_CONTRACT_VERSION,
            candidates: request.candidates.map((_, index) => ({
                index,
                support: [],
            })),
            proposal: null,
            confidence: null,
            uncovered,
            curve: served,
            policy: null,
        };
    }
    const nearest = playbookNearestUnits(request.position, entries, request.k);
    const changes = request.candidates.map((after) =>
        namedDifference(after, request.position)
    );
    const support: PlaybookSupport[][] = request.candidates.map(() => []);
    for (let n = 0; n < nearest.length; n++) {
        const { entry, distance } = nearest[n];
        playbookSupportedCandidates(entry, changes).forEach(
            (moveDistance, index) => {
                support[index].push({
                    entryId: entry.id,
                    source: { id: entry.source.id, kind: entry.source.kind },
                    distance,
                    moveDistance,
                });
            }
        );
    }
    // `support[c]` was filled nearest first, so each vote is summed in the
    // one order the service sums it in.
    let proposal: number | null = null;
    let proposalVote = 0;
    let proposalSum = Infinity;
    for (let c = 0; c < support.length; c++) {
        const list = support[c];
        if (list.length === 0) continue;
        let vote = 0;
        let sum = 0;
        for (let s = 0; s < list.length; s++) {
            vote += playbookVote(list[s].distance);
            sum += list[s].distance;
        }
        if (
            proposal === null ||
            vote > proposalVote ||
            (vote === proposalVote && sum < proposalSum)
        ) {
            proposal = c;
            proposalVote = vote;
            proposalSum = sum;
        }
    }
    const candidates = support.map((list, index) => ({
        index,
        support: list
            .slice()
            .sort(
                (a, b) =>
                    a.distance - b.distance ||
                    (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0)
            ),
    }));
    return {
        contract: PLAYBOOK_CONTRACT_VERSION,
        candidates,
        proposal,
        // Summed over the answer's own order (distance, then entry id), the
        // one order the service sums it in.
        confidence:
            proposal === null
                ? null
                : playbookSupportConfidence(candidates[proposal].support),
        uncovered: null,
        curve: served,
        policy: playbookPolicyAnswer(request, policy),
    };
}

/** Records as JSON Lines: one canonical encoding per line (`canonicalJson`:
 *  keys sorted, no whitespace), so one set of records has one spelling, byte
 *  for byte, whatever produced it. */
export function playbookJsonLines(records: readonly unknown[]): string {
    let out = "";
    for (let i = 0; i < records.length; i++) {
        out += `${canonicalJson(records[i])}\n`;
    }
    return out;
}

/** The contract fixture both repositories test against: the entries the
 *  service is loaded with, the curve fitted on them (the calibration file
 *  `playbook-service load` stores beside them, point 6), the Policy's model
 *  file and margin curve file fitted on them (point 7, loaded with
 *  `--policy`), and each request with the reference answer to it — the
 *  first one answered, the second at a kind the store does not hold (point
 *  0). The files are typed loosely here: `./calibration` and
 *  `./policyStore` import this module. */
export type PlaybookContractFixture = {
    entries: PlaybookEntry[];
    calibration: object;
    policyModel: object;
    policyCurve: object;
    questions: { request: PlaybookRequest; answer: PlaybookAnswer }[];
};

/** The fixture's committed text: an `entry` line per entry, a
 *  `calibration` line, a `policyModel` and a `policyCurve` line, then per
 *  question its `request` line and its `answer` line. */
export function playbookContractText(fixture: PlaybookContractFixture): string {
    return playbookJsonLines([
        ...fixture.entries.map((entry) => ({ kind: "entry", entry })),
        { kind: "calibration", calibration: fixture.calibration },
        { kind: "policyModel", policyModel: fixture.policyModel },
        { kind: "policyCurve", policyCurve: fixture.policyCurve },
        ...fixture.questions.flatMap(({ request, answer }) => [
            { kind: "request", request },
            { kind: "answer", answer },
        ]),
    ]);
}

/** How many nearest units a Playbook reads, unless told. */
export const DEFAULT_PLAYBOOK_NEIGHBOURS = 5;

/** An entry asked back: its own position and candidates, at `k`, its
 *  candidates' kinds read off their keys. */
export function playbookEntryRequest(
    entry: PlaybookEntry,
    k: number
): PlaybookRequest {
    return playbookRequestOf(
        entry.vectors.position,
        entry.vectors.candidates,
        k,
        entry.candidates.map((c) => moveKindOfKey(c.key) ?? "")
    );
}

/** The reference answer to `entry`'s own question over `entries` with the
 *  entry's whole unit left out (`playbookEntryUnit`) — what the rest of the
 *  store says at its position. `units[j]` is `entries[j]`'s unit when the
 *  caller has them. With nothing left, the kinds gate answers: no proposal. */
export function playbookLeaveOutAnswer(
    entry: PlaybookEntry,
    entries: readonly PlaybookEntry[],
    k: number,
    units: readonly string[] = entries.map(playbookEntryUnit)
): PlaybookAnswer {
    const unit = playbookEntryUnit(entry);
    const rest = entries.filter((_, j) => units[j] !== unit);
    return playbookReferenceAnswer(playbookEntryRequest(entry, k), rest);
}

/** The proposal a contract answer makes, or `null` when it makes none. The
 *  nearest distance is read over every neighbour, supporting or not. Its
 *  pull is 0: only the store's fitted curve gives one
 *  (`calibratedProposalOfAnswer`, `./calibration`). */
export function proposalOfAnswer(
    answer: PlaybookAnswer
): PlaybookProposal | null {
    if (answer.proposal === null) return null;
    const row = answer.candidates.find((c) => c.index === answer.proposal);
    if (!row || row.support.length === 0) return null;
    let nearest = Infinity;
    for (let i = 0; i < answer.candidates.length; i++) {
        const list = answer.candidates[i].support;
        for (let j = 0; j < list.length; j++) {
            if (list[j].distance < nearest) nearest = list[j].distance;
        }
    }
    return {
        index: answer.proposal,
        nearestDistance: nearest,
        support: row.support.slice(),
        confidence: answer.confidence ?? playbookSupportConfidence(row.support),
        candidateCount: answer.candidates.length,
        pull: 0,
    };
}
