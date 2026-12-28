// What a Playbook proposal is worth (ADR 0187 Amendment III, issue #12048):
// the curve from the answer's confidence to the probability that the proposal
// is right, fitted on the store alone, and the root pull it gives.
//
// THE CONFIDENCE is the contract's (`playbookSupportConfidence`, point 5 of
// the reference answer): each supporter of the proposed move, nearest first,
// adds `1 / (1 + distance) · (1 − moveDistance / 2)`. Near agreeing entries
// add about 1 each, far or crooked ones about 0.
//
// THE CURVE is a logistic regression of "the proposal is one of the entry's
// right moves" on `ln(confidence)` and `ln(candidates)`:
//
//     p = σ(intercept + slope · ln(confidence) + candidatesSlope · ln(n))
//
// - `ln(confidence)`: as the confidence falls to 0 — no near support — the
//   probability falls to 0 when the slope is positive. A curve whose slope is
//   not positive did not learn that nearer is better: it pulls nothing
//   (`playbookPull`), so far from every entry the pull is always about zero.
// - `ln(n)`: a proposal among two candidates is right by chance half the
//   time, among ten a tenth; without it the curve would average the two.
//
// FITTED ON THE STORE ALONE (`fitPlaybookCalibration`), ON GAME QUESTIONS
// (ADR 0187 Amendment V): each game question — an owner's, a
// designated player's or a Synthetic entry (`playbookIsGameQuestion`) — is
// asked back at its own position, with its own candidates, against the WHOLE
// store with its unit left out (`playbookEntryUnit`: its game — two decisions
// a turn apart are near-copies, the rule `./split` cuts the exam by — or
// itself). A must-tier entry answers and is never asked: the tier is built
// of contrasts, one board with the opposite answer for one detail, which no
// game asks, and the pull acts in play, so it is calibrated on what play
// asks. No
// exam Verdict is read: the curve measures agreement with the judges that
// wrote the store (most entries are a language model's), not with the owner.
// Fitted again at every export (`playbook-export.spec.ts`): distances shrink
// as the store grows, so yesterday's curve under-reads today's confidence.
//
// THE PULL is read ABOVE CHANCE (owner ruling, 2026-12-08): "right 40% of the
// time" is worse than a coin among 2 candidates and four times chance among
// 10. The pull is how far the fitted probability exceeds `1 / n`, as a share
// of the room above it — `(p − 1/n) / (1 − 1/n)` — and 0 at or below chance.
// It is a number in [0, 1]; the search multiplies it by the one scale left,
// `EvalWeights.playbookRootWeight`, the pull at full confidence.
//
// THE CURVE BELONGS TO ONE STORE (issue #12062). A curve fitted on other
// entries under-reads or over-reads this store's confidences, so a curve is
// read only over the store it was fitted on: the calibration names its
// entries by digest (`entriesSha256`, `playbookStoreDigest`) and its
// catalogues, and `playbookCurveOfStore` hands out the curve only when both
// match the entries at hand — otherwise none, and proposals pull nothing.
// The service holds the curve the same way and serves it in its answer
// (contract 5); the pull is read off it here, on Tolaria's side only.
//
// THE POLICY'S PROPOSAL (contract 7). When the answer carries
// the Playbook Policy's reading, the root proposal is the Policy's top-scored
// candidate, and its pull is read off the Policy's MARGIN curve — the top
// score less the second, `p = σ(intercept + slope · margin + candidatesSlope ·
// ln(n))`, fitted in cross-validation over the store by the private export —
// the same share of the room above chance (`playbookPolicyPull`). A sure
// proposal pulls more than a close call. The likeness reading stays in the
// proposal for the DecisionTrace — the entries behind the Policy's move, and
// the move it would have proposed — and pulls nothing
// (`policyProposalOfAnswer`).
//
// Pure, no engine import: the export's engine half and a script both read it.

import type { PlaybookProposal } from "./consult";
import {
    PLAYBOOK_CONTRACT_VERSION,
    playbookEntryUnit,
    playbookLeaveOutAnswer,
    playbookSupportConfidence,
    proposalOfAnswer,
    type PlaybookAnswer,
    type PlaybookCurve,
    type PlaybookPolicyCurve,
} from "./contract";
import type { PlaybookSourceKind } from "./source";
import type { PlaybookEntry } from "./types";
import { sha256Hex } from "../verdicts/sha256";

/** The calibration layout this module writes. A reader refuses any other.
 *  2 = the store's digest (`entriesSha256`, issue #12062); 3 = fitted on
 *  game questions, `counts.questions` (issue #12172). */
export const PLAYBOOK_CALIBRATION_SCHEMA = 3;

/** The ridge on the slopes of the fit (never on the intercept): enough to
 *  keep a small or separable store finite, too small to move a fit on
 *  hundreds of entries. */
export const PLAYBOOK_CALIBRATION_RIDGE = 1e-2;

/** What the leave-one-out read, for the report and the research note. */
export type PlaybookCalibrationCounts = {
    /** Entries of the store the questions were asked against. */
    entries: number;
    /** Units of the store: games, `must` positions with their variants,
     *  plus one per other entry no game names. */
    units: number;
    /** Game questions asked back (`playbookIsGameQuestion`). */
    questions: number;
    /** Questions the rest of the store proposed a move for. */
    answered: number;
    /** Of those, proposals among the entry's right moves. */
    right: number;
};

/** One fitted curve. */
export type PlaybookCalibration = {
    schema: typeof PLAYBOOK_CALIBRATION_SCHEMA;
    /** The contract whose confidence the curve reads. */
    contract: typeof PLAYBOOK_CONTRACT_VERSION;
    /** Neighbours read per question, at the fit and in play. */
    k: number;
    intercept: number;
    slope: number;
    candidatesSlope: number;
    counts: PlaybookCalibrationCounts;
    /** The catalogues the store's vectors were computed under. */
    catalogueVersions: string[];
    /** The store the curve was fitted on (`playbookStoreDigest`). */
    entriesSha256: string;
};

/** The digest of a store: SHA-256, hex, of every entry id in ascending
 *  order (code-unit order, the byte order of the ASCII ids the export
 *  writes), each followed by a newline. Two stores holding the same ids
 *  share it; the service computes the same over the entries it indexed. */
export function playbookStoreDigest(
    entries: readonly Pick<PlaybookEntry, "id">[]
): string {
    const ids = entries
        .map((e) => e.id)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    let text = "";
    for (let i = 0; i < ids.length; i++) text += `${ids[i]}\n`;
    return sha256Hex(text);
}

/** The catalogues a store's entries were computed under, sorted and
 *  distinct. */
export function playbookStoreCatalogues(
    entries: readonly Pick<PlaybookEntry, "catalogueVersion">[]
): string[] {
    return [...new Set(entries.map((e) => e.catalogueVersion))].sort();
}

/** The curve `calibration` gives over `entries` (point 6 of the contract):
 *  its coefficients and `k` when it was fitted on exactly these entries —
 *  the same digest, the same catalogues — else `null`. */
export function playbookCurveOfStore(
    calibration: PlaybookCalibration | undefined,
    entries: readonly PlaybookEntry[]
): PlaybookCurve | null {
    if (!calibration) return null;
    if (calibration.entriesSha256 !== playbookStoreDigest(entries)) return null;
    const catalogues = playbookStoreCatalogues(entries);
    if (
        calibration.catalogueVersions.length !== catalogues.length ||
        calibration.catalogueVersions.some((c, i) => c !== catalogues[i])
    ) {
        return null;
    }
    return {
        k: calibration.k,
        intercept: calibration.intercept,
        slope: calibration.slope,
        candidatesSlope: calibration.candidatesSlope,
    };
}

/** One entry asked back: its proposal's confidence, its candidate count, and
 *  whether the proposal was right. */
export type PlaybookCalibrationSample = {
    entryId: string;
    confidence: number;
    candidates: number;
    right: boolean;
    /** L1 to the nearest entry read. */
    nearestDistance: number;
    /** The source kind of the entry asked. */
    askedSource: PlaybookSourceKind;
    /** The source kind of the proposal's nearest supporter. */
    supporterSource: PlaybookSourceKind;
};

function sigmoid(x: number): number {
    return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
}

/** The fitted probability that a proposal of `confidence` among
 *  `candidates` moves is right. 0 for no confidence. */
export function playbookFittedProbability(
    calibration: Pick<
        PlaybookCalibration,
        "intercept" | "slope" | "candidatesSlope"
    >,
    confidence: number,
    candidates: number
): number {
    if (!(confidence > 0) || candidates < 1) return 0;
    return sigmoid(
        calibration.intercept +
            calibration.slope * Math.log(confidence) +
            calibration.candidatesSlope * Math.log(candidates)
    );
}

/** The pull of a proposal, in [0, 1]: how far the fitted probability exceeds
 *  chance among `candidates`, as a share of the room above chance. 0 at or
 *  below chance, with fewer than two candidates, with no calibration, and
 *  under a curve that does not rise with the confidence. */
export function playbookPull(
    calibration:
        | Pick<PlaybookCurve, "intercept" | "slope" | "candidatesSlope">
        | null
        | undefined,
    confidence: number,
    candidates: number
): number {
    if (!calibration || !(calibration.slope > 0) || candidates < 2) return 0;
    const p = playbookFittedProbability(calibration, confidence, candidates);
    const chance = 1 / candidates;
    if (!(p > chance)) return 0;
    return (p - chance) / (1 - chance);
}

/** The proposal `answer` makes, with the pull the curve it carries gives it
 *  (point 6; 0 with none). */
export function calibratedProposalOfAnswer(
    answer: PlaybookAnswer
): PlaybookProposal | null {
    const calibration = answer.curve;
    const proposal = proposalOfAnswer(answer);
    if (!proposal) return null;
    return {
        ...proposal,
        pull: playbookPull(
            calibration,
            proposal.confidence,
            proposal.candidateCount
        ),
    };
}

/** The pull of the Policy's proposal, in [0, 1]: its margin curve's
 *  probability above chance among `candidates`, as a share of the room above
 *  chance — `playbookPull`'s reading over the margin instead of the
 *  likeness confidence. 0 at or below chance, with fewer than two
 *  candidates, with no curve, and under a curve that does not rise with the
 *  margin. */
export function playbookPolicyPull(
    curve: PlaybookPolicyCurve | null | undefined,
    margin: number,
    candidates: number
): number {
    if (!curve || !(curve.slope > 0) || candidates < 2) return 0;
    if (!Number.isFinite(margin) || margin < 0) return 0;
    const p = sigmoid(
        curve.intercept +
            curve.slope * margin +
            curve.candidatesSlope * Math.log(candidates)
    );
    const chance = 1 / candidates;
    if (!(p > chance)) return 0;
    return (p - chance) / (1 - chance);
}

/** The proposed candidate's score less the best of the others; 0 with
 *  fewer than two candidates, on a tie, or when `top` is not the top score
 *  (a malformed answer pulls nothing rather than another pair's margin). */
export function playbookPolicyMargin(
    scores: readonly number[],
    top: number
): number {
    if (scores.length < 2 || top < 0 || top >= scores.length) return 0;
    let other = -Infinity;
    for (let c = 0; c < scores.length; c++) {
        if (c !== top && scores[c] > other) other = scores[c];
    }
    return Math.max(0, scores[top] - other);
}

/** How many candidates below its proposal a Policy reading names. */
export const PLAYBOOK_RUNNERS_UP = 2;

/** The candidates scored right below `top`, best first (ties to the lower
 *  index), at most `PLAYBOOK_RUNNERS_UP`, each with `top`'s score less its
 *  own. The first one's margin is `playbookPolicyMargin`. */
export function playbookPolicyRunnersUp(
    scores: readonly number[],
    top: number
): { index: number; margin: number }[] {
    return scores
        .map((score, index) => ({ index, score }))
        .filter(({ index }) => index !== top)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, PLAYBOOK_RUNNERS_UP)
        .map(({ index, score }) => ({
            index,
            margin: Math.max(0, scores[top] - score),
        }));
}

/** The root proposal `answer` makes through the Policy's reading (contract
 *  7, issue #13809): its top-scored candidate, pulling what the margin curve
 *  says. The likeness reading rides beside it, pulling nothing: the entries
 *  supporting the Policy's candidate, the nearest entry read, and the
 *  candidate the likeness reading itself proposes. `null` when the answer
 *  carries no Policy reading — none held, an uncovered question, an answer
 *  of an older contract — or the Policy proposes no candidate of the
 *  answer. */
export function policyProposalOfAnswer(
    answer: PlaybookAnswer
): PlaybookProposal | null {
    if (answer.contract !== PLAYBOOK_CONTRACT_VERSION) return null;
    const policy = answer.policy;
    if (!policy || policy.proposal === null) return null;
    const { candidates } = answer;
    if (
        policy.scores.length !== candidates.length ||
        policy.proposal < 0 ||
        policy.proposal >= candidates.length
    ) {
        return null;
    }
    const row = candidates.find((c) => c.index === policy.proposal);
    const support = row ? row.support.slice() : [];
    let nearest = Infinity;
    for (let i = 0; i < candidates.length; i++) {
        const list = candidates[i].support;
        for (let j = 0; j < list.length; j++) {
            if (list[j].distance < nearest) nearest = list[j].distance;
        }
    }
    const margin = playbookPolicyMargin(policy.scores, policy.proposal);
    return {
        index: policy.proposal,
        nearestDistance: nearest,
        support,
        confidence: playbookSupportConfidence(support),
        candidateCount: candidates.length,
        pull: playbookPolicyPull(policy.curve, margin, candidates.length),
        policy: {
            margin,
            runnersUp: playbookPolicyRunnersUp(policy.scores, policy.proposal),
            likeness:
                answer.proposal === null
                    ? null
                    : {
                          index: answer.proposal,
                          confidence: answer.confidence ?? 0,
                      },
        },
    };
}

/** The unit an entry is left out with: the contract's (`playbookEntryUnit`)
 *  — its game, a must-tier entry's `must` position with every variant of it,
 *  or itself. */
export function playbookLeaveOutUnit(entry: PlaybookEntry): string {
    return playbookEntryUnit(entry);
}

/** Whether an entry is a question the curve is fitted on: one a game asks —
 *  every source but the must tier (ADR 0187 Amendment V, owner's ruling of
 *  2026-12-09) and the Parallel Scenarios written from it (issue #13803):
 *  positions written to teach a rule, never asked by a game. Either is an
 *  answer of the fit, never a question of it. */
export function playbookIsGameQuestion(
    entry: Pick<PlaybookEntry, "source">
): boolean {
    return (
        entry.source.kind !== "must-tier" && entry.source.kind !== "parallel"
    );
}

/** Every entry of `entries` that `asked` admits (every one, unless told)
 *  asked back against the whole store with its unit left out, by the
 *  contract's reference answer at `k` neighbours. An entry the rest of the
 *  store proposes nothing for yields no sample. */
export function playbookLeaveOneOutSamples(
    entries: readonly PlaybookEntry[],
    k: number,
    asked: (entry: PlaybookEntry) => boolean = () => true
): PlaybookCalibrationSample[] {
    const units = entries.map(playbookLeaveOutUnit);
    const out: PlaybookCalibrationSample[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!asked(entry)) continue;
        const answer = playbookLeaveOutAnswer(entry, entries, k, units);
        if (answer.proposal === null || answer.confidence === null) continue;
        let nearest = Infinity;
        for (let c = 0; c < answer.candidates.length; c++) {
            const support = answer.candidates[c].support;
            for (let j = 0; j < support.length; j++) {
                if (support[j].distance < nearest)
                    nearest = support[j].distance;
            }
        }
        out.push({
            entryId: entry.id,
            confidence: answer.confidence,
            candidates: entry.candidates.length,
            right: entry.rightIndexes.includes(answer.proposal),
            nearestDistance: nearest,
            askedSource: entry.source.kind,
            // The proposal's support is nearest first and never empty.
            supporterSource:
                answer.candidates[answer.proposal].support[0].source.kind,
        });
    }
    return out;
}

/** Logistic regression of `right` on `[1, ln(confidence), ln(candidates)]`
 *  by Newton's method, ridge `PLAYBOOK_CALIBRATION_RIDGE` on the slopes.
 *  Deterministic: a fixed start, a fixed iteration cap, one summation
 *  order. A sample of no confidence carries no `ln` and is dropped. */
export function fitPlaybookCurve(
    samples: readonly PlaybookCalibrationSample[]
): { intercept: number; slope: number; candidatesSlope: number } {
    const rows = samples
        .filter((s) => s.confidence > 0 && s.candidates >= 1)
        .map((s) => ({
            x: [1, Math.log(s.confidence), Math.log(s.candidates)],
            y: s.right ? 1 : 0,
        }));
    let w = [0, 0, 0];
    if (rows.length === 0)
        return { intercept: 0, slope: 0, candidatesSlope: 0 };
    for (let iter = 0; iter < 100; iter++) {
        const g = [0, 0, 0];
        const h = [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
        ];
        for (let i = 0; i < rows.length; i++) {
            const { x, y } = rows[i];
            const p = sigmoid(w[0] * x[0] + w[1] * x[1] + w[2] * x[2]);
            const r = p * (1 - p);
            for (let a = 0; a < 3; a++) {
                g[a] += (p - y) * x[a];
                for (let b = 0; b < 3; b++) h[a][b] += r * x[a] * x[b];
            }
        }
        for (let a = 1; a < 3; a++) {
            g[a] += PLAYBOOK_CALIBRATION_RIDGE * w[a];
            h[a][a] += PLAYBOOK_CALIBRATION_RIDGE;
        }
        // A degenerate column (every sample at one candidate count) leaves
        // `h` singular: a tiny diagonal keeps the step defined, and the
        // ridge holds that slope at 0.
        for (let a = 0; a < 3; a++) h[a][a] += 1e-12;
        const step = solve3(h, g);
        w = [w[0] - step[0], w[1] - step[1], w[2] - step[2]];
        if (Math.max(...step.map(Math.abs)) < 1e-10) break;
    }
    return { intercept: w[0], slope: w[1], candidatesSlope: w[2] };
}

/** `h⁻¹ g` for a symmetric 3×3 `h`, by Gaussian elimination with partial
 *  pivoting. */
function solve3(h: number[][], g: number[]): number[] {
    const m = h.map((row, i) => [...row, g[i]]);
    for (let c = 0; c < 3; c++) {
        let pivot = c;
        for (let r = c + 1; r < 3; r++) {
            if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
        }
        [m[c], m[pivot]] = [m[pivot], m[c]];
        for (let r = c + 1; r < 3; r++) {
            const f = m[r][c] / m[c][c];
            for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k];
        }
    }
    const x = [0, 0, 0];
    for (let r = 2; r >= 0; r--) {
        let sum = m[r][3];
        for (let k = r + 1; k < 3; k++) sum -= m[r][k] * x[k];
        x[r] = sum / m[r][r];
    }
    return x;
}

/** The store's curve: its game questions' leave-one-out samples at `k`,
 *  fitted. */
export function fitPlaybookCalibration(
    entries: readonly PlaybookEntry[],
    k: number
): { calibration: PlaybookCalibration; samples: PlaybookCalibrationSample[] } {
    const samples = playbookLeaveOneOutSamples(
        entries,
        k,
        playbookIsGameQuestion
    );
    const curve = fitPlaybookCurve(samples);
    return {
        calibration: {
            schema: PLAYBOOK_CALIBRATION_SCHEMA,
            contract: PLAYBOOK_CONTRACT_VERSION,
            k,
            ...curve,
            counts: {
                entries: entries.length,
                units: new Set(entries.map(playbookLeaveOutUnit)).size,
                questions: entries.filter(playbookIsGameQuestion).length,
                answered: samples.length,
                right: samples.filter((s) => s.right).length,
            },
            catalogueVersions: playbookStoreCatalogues(entries),
            entriesSha256: playbookStoreDigest(entries),
        },
        samples,
    };
}

/** A calibration read back from its file, refused unless it is this
 *  module's layout for this contract. */
export function playbookCalibrationOfText(
    text: string,
    name: string
): PlaybookCalibration {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        throw new Error(`${name}: not JSON`);
    }
    const c = value as Partial<PlaybookCalibration> | null;
    if (!c || typeof c !== "object") throw new Error(`${name}: not a curve`);
    if (c.schema !== PLAYBOOK_CALIBRATION_SCHEMA) {
        throw new Error(
            `${name}: schema ${String(c.schema)}, expected ${PLAYBOOK_CALIBRATION_SCHEMA}`
        );
    }
    if (c.contract !== PLAYBOOK_CONTRACT_VERSION) {
        throw new Error(
            `${name}: fitted under contract ${String(c.contract)}, this build reads ${PLAYBOOK_CONTRACT_VERSION} — fit it again (playbook:export)`
        );
    }
    const fields = ["intercept", "slope", "candidatesSlope"] as const;
    for (let f = 0; f < fields.length; f++) {
        const field = fields[f];
        if (typeof c[field] !== "number" || !Number.isFinite(c[field])) {
            throw new Error(`${name}: ${field} is not a finite number`);
        }
    }
    if (typeof c.k !== "number" || !Number.isInteger(c.k) || c.k < 1) {
        throw new Error(`${name}: k is not a positive integer`);
    }
    if (typeof c.entriesSha256 !== "string") {
        throw new Error(`${name}: no entriesSha256`);
    }
    if (
        !Array.isArray(c.catalogueVersions) ||
        !c.catalogueVersions.every((v) => typeof v === "string")
    ) {
        throw new Error(`${name}: catalogueVersions is not a list of strings`);
    }
    return c as PlaybookCalibration;
}

/** One reliability row: proposals in a confidence band, how many were right,
 *  and the curve's mean probability there. */
export type PlaybookReliabilityRow = {
    from: number;
    to: number;
    proposals: number;
    right: number;
    meanFitted: number;
    meanPull: number;
};

/** The samples in `bands` equal-count confidence bands, each read against the
 *  curve — what the research note prints beside the fit. */
export function playbookReliability(
    calibration: PlaybookCalibration,
    samples: readonly PlaybookCalibrationSample[],
    bands: number
): PlaybookReliabilityRow[] {
    const sorted = samples.slice().sort((a, b) => a.confidence - b.confidence);
    const rows: PlaybookReliabilityRow[] = [];
    for (let b = 0; b < bands; b++) {
        const slice = sorted.slice(
            Math.floor((b * sorted.length) / bands),
            Math.floor(((b + 1) * sorted.length) / bands)
        );
        if (slice.length === 0) continue;
        let fitted = 0;
        let pull = 0;
        for (let i = 0; i < slice.length; i++) {
            const s = slice[i];
            fitted += playbookFittedProbability(
                calibration,
                s.confidence,
                s.candidates
            );
            pull += playbookPull(calibration, s.confidence, s.candidates);
        }
        rows.push({
            from: slice[0].confidence,
            to: slice[slice.length - 1].confidence,
            proposals: slice.length,
            right: slice.filter((s) => s.right).length,
            meanFitted: fitted / slice.length,
            meanPull: pull / slice.length,
        });
    }
    return rows;
}

/** The samples of one source kind: how many, how many right, the slope a
 *  curve fitted on them alone has on `ln(confidence)`, and the right share
 *  per equal-count confidence band, low to high. */
export type PlaybookSourceReliabilityRow = {
    source: PlaybookSourceKind;
    proposals: number;
    right: number;
    slope: number;
    bands: { proposals: number; right: number }[];
};

/** The samples split by the source kind of the entry asked (`"asked"`) or of
 *  the proposal's nearest supporter (`"supporter"`), each read on its own —
 *  what the export prints beside the fit (issue #12172). Sorted by kind. */
export function playbookReliabilityBySource(
    samples: readonly PlaybookCalibrationSample[],
    by: "asked" | "supporter",
    bands: number
): PlaybookSourceReliabilityRow[] {
    const groups = new Map<PlaybookSourceKind, PlaybookCalibrationSample[]>();
    for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const kind = by === "asked" ? s.askedSource : s.supporterSource;
        const list = groups.get(kind);
        if (list) list.push(s);
        else groups.set(kind, [s]);
    }
    return [...groups.entries()]
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([source, list]) => {
            const sorted = list
                .slice()
                .sort((a, b) => a.confidence - b.confidence);
            const rows: { proposals: number; right: number }[] = [];
            for (let b = 0; b < bands; b++) {
                const slice = sorted.slice(
                    Math.floor((b * sorted.length) / bands),
                    Math.floor(((b + 1) * sorted.length) / bands)
                );
                rows.push({
                    proposals: slice.length,
                    right: slice.filter((s) => s.right).length,
                });
            }
            return {
                source,
                proposals: list.length,
                right: list.filter((s) => s.right).length,
                slope: fitPlaybookCurve(list).slope,
                bands: rows,
            };
        });
}
