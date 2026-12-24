// Verdicts through the REAL search (issue #4764, PRD #4754) — `bun run
// verdicts:search`.
//
// The Eval Pair report asks whether the EVALUATION orders a verdict's
// candidates. Some verdicts it never can: a timing pair (`evalPairs.ts`
// header) reaches the same board either way, so it leaves the fit and is
// "checked by the search". This is that check, and it is run over the whole
// corpus rather than the timing verdicts alone, so the timing class is read
// beside every other class instead of in isolation.
//
// Deterministic by the blade contract: a fixed `iterations` budget (never
// wall-clock) and explicit seeds, the position rebuilt per seed through the
// same builder the pairs use. Report-only — never a gate: agreement below one
// is a measurement, and the verdicts it names are what a root rule or a term
// has to answer for.

import {
    moveKey,
    playbookRootCandidates,
    searchWithTrace,
    type DecisionTrace,
} from "../../search";
import type { DeckKnowledgeBySeat } from "../../deckKnowledge";
import type { Playbook } from "../playbook/consult";
import { getSearchVariant, resolveEvalWeights } from "../searchVariant";
import type { Move } from "../../moves";
import type { GameState } from "../../state";
import { makeInterchangeableKeyer } from "../interchangeable";
import { bladeDeckKnowledge } from "../blade/runner";
import { seatPlayerId } from "../blade/matcher";
import { describeMove } from "../../describeMove";
import { buildVerdictState, scenarioOfVerdict } from "./position";
import { evalPairsOf, resolveVerdictMoves } from "./evalPairs";
import { verdictDecisionClass } from "./coverage";
import {
    formatAgreementTally,
    formatBurned,
    heldOutVerdicts,
    type AgreementTally,
    type BurnedCount,
} from "./heldOutAgreement";
import { agreesWithVerdict, isIndifferent } from "./grade";
import type { Verdict } from "./types";

export type VerdictSearchBudget = { iterations: number; seeds: number[] };

/** One verdict, searched. */
export type VerdictSearchRow = {
    verdictId: string;
    /** The class the verdict teaches (`verdictDecisionClass`), or
     *  `"unclassified"`. */
    class: string;
    /** Whether any of its pairs is a TIMING pair — the class the search, not
     *  the fit, is answerable for. */
    timing: boolean;
    /** Seeds the search picked an allowed candidate on. */
    agreed: number;
    seeds: number;
    /** What the search picked on each seed, as the describer reads it. */
    picks: string[];
    /** The same picks as the verdict candidate each one is, `-1` for a move
     *  that is none of them. Set on every searched row. */
    pickIndexes?: number[];
    /** Set when the verdict could not be searched at all. */
    error?: string;
    /** Set when the verdict is graded Indifferent (`grade.ts`): it carries no
     *  weight, so it is not searched (`seeds` 0) and every tally leaves it
     *  out, counting it on its own line. */
    indifferent?: true;
    /** Wall-clock milliseconds the searches took, every seed together: a
     *  cost reading, never an input to a pick. */
    searchMs?: number;
    /** Per seed: the iterations the search ran, and the root visits the
     *  Playbook's pull bought among them (0 when nothing pulled). */
    iterations?: number[];
    boughtVisits?: number[];
    /** What a Playbook handed to the run proposed here (ADR 0187). */
    playbook?: VerdictPlaybookReading;
};

/** The Playbook's first proposal on a verdict's position, read once, with no
 *  search behind it — and, per seed, whether the search played it. */
export type VerdictPlaybookReading = {
    /** The verdict candidate the proposal is, or `null`: nothing proposed,
     *  or a move that is none of the verdict's candidates. */
    proposed: number | null;
    /** The proposal as the describer reads it, the verdict's candidate or
     *  not; `null` with nothing proposed. */
    proposal?: string | null;
    /** "Playbook alone": the proposal, taken as the pick, agrees with the
     *  verdict (`agreesWithVerdict`). `false` when nothing is proposed. */
    agrees: boolean;
    /** L1 to the nearest entry read, or `null` with no proposal. */
    nearestDistance: number | null;
    /** Entries supporting the proposed move. */
    support: number;
    /** The answer's confidence and the proposal's pull off the store's
     *  fitted curve (issue #12048); `null` with no proposal. */
    confidence: number | null;
    pull: number | null;
    /** Wall-clock milliseconds the question took, in memory. */
    ms: number;
    /** Per seed: the search's pick is the proposed move. */
    pickIsProposal: boolean[];
    /** Per seed: how far the proposal's root score sits below the best move's
     *  (`DecisionTrace.bestScore`), as that search scored them; negative when
     *  it scores above. `null` when the search never opened the proposal, or
     *  nothing was proposed (issue #14280). */
    scoreGaps?: (number | null)[];
};

/**
 * Run `verdict`'s position through `searchWithTrace` once per seed and count
 * the seeds on which the pick AGREES (`agreesWithVerdict`): an allowed
 * candidate (its right candidates, or everything but its forbidden ones), or
 * an alternative its Preferred grade accepts. An Indifferent verdict is not
 * searched: its row says so and holds no seed. The pick is matched to a
 * candidate by structural key, then by interchangeability — the same two
 * steps `evalPairsOf` resolves a candidate with, so an allowed copy of a card
 * counts whichever twin the search happened to take.
 */
export function searchVerdict(
    verdict: Verdict,
    budget: VerdictSearchBudget,
    // ADR 0187 — a Playbook to read the position with. It is asked once,
    // before any seed, and its proposal is read against the verdict and each
    // seed's pick. The SEARCH is handed it only when the run's weights give
    // it a say (`playbookRootWeight` or `playbookScoreTerm` above 0, a search
    // variant): at 0 the searches are today's, byte for byte, and the reading is beside them.
    playbook?: Playbook
): VerdictSearchRow {
    const cls = verdictDecisionClass(verdict) ?? "unclassified";
    const base = {
        verdictId: verdict.id,
        class: cls,
        agreed: 0,
        seeds: budget.seeds.length,
        picks: [] as string[],
    };
    if (isIndifferent(verdict)) {
        return { ...base, seeds: 0, timing: false, indifferent: true };
    }
    const pairs = evalPairsOf(verdict);
    const timing = pairs.timing.length > 0;
    if (pairs.error !== undefined) {
        return { ...base, timing, error: pairs.error };
    }

    const resolved = resolveEvalWeights(getSearchVariant());
    const steer =
        playbook !== undefined &&
        (resolved.playbookRootWeight > 0 ||
            (getSearchVariant()?.playbookScoreTerm ?? 0) > 0);
    let reading: VerdictPlaybookReading | undefined;
    let proposedMove: Move | null = null;
    let agreed = 0;
    let searchMs = 0;
    const picks: string[] = [];
    const pickIndexes: number[] = [];
    const iterations: number[] = [];
    const boughtVisits: number[] = [];
    const seedList = budget.seeds;
    for (let i = 0; i < seedList.length; i++) {
        const seed = seedList[i];
        const state = buildVerdictState(verdict);
        const botId = seatPlayerId(state, verdict.seat);
        const resolved = resolveVerdictMoves(verdict, state, botId);
        if ("error" in resolved) {
            return { ...base, timing, error: resolved.error };
        }
        const deckKnowledge = bladeDeckKnowledge(
            state,
            scenarioOfVerdict(verdict)
        );
        if (playbook && reading === undefined) {
            const asked = askPlaybook(
                verdict,
                playbook,
                state,
                botId,
                resolved.moves,
                deckKnowledge
            );
            reading = asked.reading;
            proposedMove = asked.move;
        }
        const started = performance.now();
        const { move, trace } = searchWithTrace(
            state,
            botId,
            { iterations: budget.iterations },
            seed,
            deckKnowledge,
            undefined,
            undefined,
            steer ? playbook : undefined
        );
        searchMs += performance.now() - started;
        iterations.push(trace?.iterationsCompleted ?? 0);
        boughtVisits.push(trace?.playbook?.boughtVisits ?? 0);
        picks.push(move ? describeMove(move, state) : "(no move)");
        const index = move ? candidateIndexOf(state, resolved.moves, move) : -1;
        pickIndexes.push(index);
        if (index >= 0 && agreesWithVerdict(verdict, index)) agreed++;
        if (reading) {
            reading.pickIsProposal.push(
                move !== null &&
                    proposedMove !== null &&
                    candidateIndexOf(state, [proposedMove], move) === 0
            );
            reading.scoreGaps!.push(scoreGapOf(state, trace, proposedMove));
        }
    }
    return {
        ...base,
        timing,
        agreed,
        picks,
        pickIndexes,
        searchMs: Math.round(searchMs),
        iterations,
        boughtVisits,
        ...(reading ? { playbook: reading } : {}),
    };
}

/** Ask `playbook` the question the search would ask on this position — the
 *  real root's candidates (`playbookRootCandidates`) — and read its first
 *  proposal against the verdict. */
function askPlaybook(
    verdict: Verdict,
    playbook: Playbook,
    state: GameState,
    botId: string,
    verdictMoves: readonly Move[],
    deckKnowledge: DeckKnowledgeBySeat | undefined
): { reading: VerdictPlaybookReading; move: Move | null } {
    const started = performance.now();
    const root = playbookRootCandidates(state, botId, deckKnowledge);
    const proposal = root
        ? playbook.propose({
              state: root.state,
              seatId: botId,
              moves: root.moves,
              deckKnowledge,
          })
        : null;
    const ms = performance.now() - started;
    const move =
        root && proposal && proposal.index >= 0
            ? (root.moves[proposal.index] ?? null)
            : null;
    const index = move ? candidateIndexOf(state, verdictMoves, move) : -1;
    return {
        move,
        reading: {
            proposed: index >= 0 ? index : null,
            proposal: move ? describeMove(move, state) : null,
            agrees: index >= 0 && agreesWithVerdict(verdict, index),
            nearestDistance: move ? (proposal?.nearestDistance ?? null) : null,
            support: move ? (proposal?.support.length ?? 0) : 0,
            confidence: move ? (proposal?.confidence ?? null) : null,
            pull: move ? (proposal?.pull ?? null) : null,
            ms: Math.round(ms * 10) / 10,
            pickIsProposal: [],
            scoreGaps: [],
        },
    };
}

/** `VerdictPlaybookReading.scoreGaps`, for one search. */
function scoreGapOf(
    state: GameState,
    trace: DecisionTrace | null,
    proposed: Move | null
): number | null {
    if (!trace || trace.bestScore === undefined || !proposed) return null;
    const opened = trace.candidates.filter((c) => c.visits > 0);
    const index = candidateIndexOf(
        state,
        opened.map((c) => c.move),
        proposed
    );
    return index < 0 ? null : trace.bestScore - opened[index].score;
}

function candidateIndexOf(
    state: GameState,
    moves: readonly Move[],
    picked: Move
): number {
    const key = moveKey(picked);
    const exact = moves.findIndex((m) => moveKey(m) === key);
    if (exact >= 0) return exact;
    const collapse = makeInterchangeableKeyer(state);
    const pickedCollapsed = collapse(picked);
    return moves.findIndex((m) => collapse(m) === pickedCollapsed);
}

/** Agreement per verdict, then per class, then the timing class beside the
 *  rest — the table the PR of a root rule quotes before and after. */
export function formatVerdictSearchReport(
    allRows: readonly VerdictSearchRow[],
    budgetLine: string
): string {
    // An Indifferent verdict carries no weight: listed, never tallied.
    const indifferent = allRows.filter((r) => r.indifferent === true).length;
    const rows = allRows.filter((r) => r.indifferent !== true);
    const out: string[] = [
        `== verdicts through the search (issue #4764) — ${rows.length} verdicts, ${budgetLine}`,
        `  indifferent        : ${indifferent} verdicts graded Indifferent, not searched (no weight, outside every count)`,
    ];
    const ratio = (a: number, s: number) =>
        s === 0 ? "—" : `${a}/${s} (${((100 * a) / s).toFixed(1)}%)`;
    const tally = (subset: readonly VerdictSearchRow[]) => {
        const ok = subset.filter((r) => r.error === undefined);
        return ratio(
            ok.reduce((n, r) => n + r.agreed, 0),
            ok.reduce((n, r) => n + r.seeds, 0)
        );
    };

    out.push(`  all                : ${tally(rows)}`);
    out.push(`  timing             : ${tally(rows.filter((r) => r.timing))}`);
    out.push(`  everything else    : ${tally(rows.filter((r) => !r.timing))}`);
    const classes = [...new Set(rows.map((r) => r.class))].sort();
    out.push("\n== by class (seed agreement)");
    for (let i = 0; i < classes.length; i++) {
        const cls = classes[i];
        const subset = rows.filter((r) => r.class === cls);
        out.push(
            `  ${cls.padEnd(18)} : ${tally(subset)}  (${subset.length} verdicts)`
        );
    }

    out.push("\n== per verdict (agreed/seeds, T = timing, IND = Indifferent)");
    for (let i = 0; i < allRows.length; i++) {
        const row = allRows[i];
        if (row.indifferent === true) {
            out.push(`    IND   ${row.verdictId}`);
            continue;
        }
        const mark = row.timing ? "T" : " ";
        if (row.error !== undefined) {
            out.push(`  ERR ${mark} ${row.verdictId}: ${row.error}`);
            continue;
        }
        out.push(
            `  ${`${row.agreed}/${row.seeds}`.padStart(5)} ${mark} ${row.verdictId}`
        );
        if (row.agreed < row.seeds) {
            out.push(`          picks: ${row.picks.join(" | ")}`);
        }
    }
    return out.join("\n");
}

/**
 * Pick agreement on the held-out side (issue #3982): `searchVerdict` over the
 * Verdicts the Weight Fit never read, and only those — the side filter
 * (`heldOutVerdicts`) runs BEFORE any search, so a fit-side Verdict costs
 * nothing and cannot enter the number. `search` is a port for the test that
 * proves it. `shard` keeps every `of`-th Verdict from `index` on, counted
 * after the split: `of` processes read the side between them, each Verdict
 * once (issue #13712). A shard's rows are part of a number, never the number.
 */
export function searchHeldOutVerdicts(
    verdicts: readonly Verdict[],
    testPositions: ReadonlySet<string>,
    budgetOf: (verdict: Verdict) => VerdictSearchBudget,
    search: (
        verdict: Verdict,
        budget: VerdictSearchBudget
    ) => VerdictSearchRow = searchVerdict,
    shard: { index: number; of: number } = { index: 0, of: 1 }
): VerdictSearchRow[] {
    return heldOutVerdicts(verdicts, testPositions)
        .filter((_, i) => i % shard.of === shard.index)
        .map((v) => search(v, budgetOf(v)));
}

/** Why a held-out run is no receipt (issue #8698), or `[]` when it is: the
 *  `verdicts:pick-agreement` runner fails on any line, so a run that exits 0
 *  searched at least one verdict and could search every one of them — its
 *  block is the held-out receipt a strength claim owes (ADR 0138). Agreement
 *  itself is never a refusal: the number is a reading, not a gate. */
export function heldOutReceiptRefusals(
    rows: readonly VerdictSearchRow[]
): string[] {
    // An Indifferent row was never searched: a split of nothing else
    // measures nothing either.
    if (rows.every((r) => r.indifferent === true))
        return [
            "no held-out verdict was searched — an empty split measures nothing",
        ];
    return rows
        .filter((r) => r.error !== undefined)
        .map((r) => `unsearchable: ${r.verdictId} — ${r.error}`);
}

/** Held-out pick agreement: aggregate and per Decision Class, each over `n`
 *  searched VERDICTS (a verdict that could not be searched is not one) with the
 *  seed tally beside it, flagged `indicative` under `INDICATIVE_BELOW`. Timing
 *  verdicts stay in — the search, not the fit, is answerable for them — and are
 *  read on their own line. */
export function formatHeldOutPickAgreement(
    rows: readonly VerdictSearchRow[],
    budgetLine: string,
    burned: BurnedCount
): string {
    // An Indifferent verdict is outside the denominator, counted on its line.
    const indifferent = rows.filter((r) => r.indifferent === true).length;
    const graded = rows.filter((r) => r.indifferent !== true);
    const searched = graded.filter((r) => r.error === undefined);
    // A verdict agrees when the search picked an agreeing candidate (allowed,
    // or an accepted alternative) on every seed; the seed-level share is
    // printed beside it.
    const verdictTally = (subset: readonly VerdictSearchRow[]): string => {
        const t: AgreementTally = {
            agreed: subset.filter((r) => r.agreed === r.seeds).length,
            n: subset.length,
        };
        const seeds = subset.reduce((n, r) => n + r.seeds, 0);
        const seedsAgreed = subset.reduce((n, r) => n + r.agreed, 0);
        return `${formatAgreementTally(t)}  [seeds ${seedsAgreed}/${seeds}]`;
    };
    const out = [
        `== held-out pick agreement (issue #3982) — verdicts whose every seed picked an allowed candidate or an accepted alternative, held-out side only, ${budgetLine}`,
        formatBurned(burned),
        `  all                : ${verdictTally(searched)}`,
        `  timing             : ${verdictTally(searched.filter((r) => r.timing))}`,
        `  everything else    : ${verdictTally(searched.filter((r) => !r.timing))}`,
        `  unsearchable       : ${graded.length - searched.length} verdicts (errors, not agreement evidence)`,
        `  indifferent        : ${indifferent} verdicts graded Indifferent (no weight, outside the denominator)`,
        "  by Decision Class",
    ];
    const clsList = [...new Set(searched.map((r) => r.class))].sort();
    for (let i = 0; i < clsList.length; i++) {
        const cls = clsList[i];
        out.push(
            `    ${cls.padEnd(16)} : ${verdictTally(searched.filter((r) => r.class === cls))}`
        );
    }
    return out.join("\n");
}

/** The Playbook's reading of a held-out run (ADR 0187), beside its pick
 *  agreement: "Playbook alone" — the first proposal taken as the pick, no
 *  search, a verdict with no proposal a miss — with the answered share, per
 *  Decision Class; then how often the search played the proposal, by the
 *  distance to the nearest entry (quartiles of this run's distances); then
 *  what asking and searching cost. Rows with no reading are left out. */
export function formatPlaybookReading(
    rows: readonly VerdictSearchRow[]
): string {
    const read = rows.filter(
        (r): r is VerdictSearchRow & { playbook: VerdictPlaybookReading } =>
            r.indifferent !== true &&
            r.error === undefined &&
            r.playbook !== undefined
    );
    const pct = (a: number, n: number) =>
        n === 0 ? "—" : `${a}/${n} (${((100 * a) / n).toFixed(1)}%)`;
    const alone = (subset: typeof read) =>
        `${pct(subset.filter((r) => r.playbook.agrees).length, subset.length)}  answered ${pct(subset.filter((r) => r.playbook.proposed !== null).length, subset.length)}`;
    const out = [
        "== Playbook alone — the first proposal as the pick, no search; no proposal = a miss",
        `  all                : ${alone(read)}`,
        "  by Decision Class",
    ];
    const classes = [...new Set(read.map((r) => r.class))].sort();
    for (let c = 0; c < classes.length; c++) {
        const cls = classes[c];
        out.push(
            `    ${cls.padEnd(16)} : ${alone(read.filter((r) => r.class === cls))}`
        );
    }

    const proposed = read.filter((r) => r.playbook.nearestDistance !== null);
    const distances = proposed
        .map((r) => r.playbook.nearestDistance as number)
        .sort((a, b) => a - b);
    const cut = (q: number) =>
        distances[
            Math.min(distances.length - 1, Math.floor(q * distances.length))
        ];
    const edges = distances.length ? [cut(0.25), cut(0.5), cut(0.75)] : [];
    const bandOf = (d: number) => edges.filter((e) => d > e).length;
    out.push(
        "\n== the search's pick is the Playbook's first proposal — seeds, by distance to the nearest entry (quartiles)"
    );
    for (let b = 0; b <= edges.length && distances.length; b++) {
        const inBand = proposed.filter(
            (r) => bandOf(r.playbook.nearestDistance as number) === b
        );
        const lo = b === 0 ? distances[0] : edges[b - 1];
        const hi =
            b === edges.length ? distances[distances.length - 1] : edges[b];
        const seeds = inBand.flatMap((r) => r.playbook.pickIsProposal);
        out.push(
            `  ${`${b === 0 ? "[" : "("}${lo}, ${hi}]`.padEnd(18)} : ${pct(seeds.filter(Boolean).length, seeds.length)} seeds, ${inBand.length} verdicts; alone ${pct(inBand.filter((r) => r.playbook.agrees).length, inBand.length)}`
        );
    }
    const seedsAll = proposed.flatMap((r) => r.playbook.pickIsProposal);
    out.push(
        `  any distance       : ${pct(seedsAll.filter(Boolean).length, seedsAll.length)} seeds`
    );

    const askMs = read.map((r) => r.playbook.ms).sort((a, b) => a - b);
    const seedMs = read
        .filter((r) => r.searchMs !== undefined && r.seeds > 0)
        .map((r) => (r.searchMs as number) / r.seeds)
        .sort((a, b) => a - b);
    const median = (xs: number[]) =>
        xs.length ? xs[Math.floor(xs.length / 2)].toFixed(1) : "—";
    out.push(
        "\n== cost (wall-clock, this machine)",
        `  asking, in memory  : median ${median(askMs)} ms per decision`,
        `  one search         : median ${median(seedMs)} ms per decision`
    );
    return out.join("\n");
}
