/**
 * The Corpus page's numbers (issue #15240) — PURE over the committed files
 * `catalogue:pack` reads.
 *
 * A card is COMPLETE when it ships a definition and the Bot was seen playing
 * THAT definition. So a hand-written card is judged only on a verdict measured
 * on its hand-written definition (`data/bot-reach-findings.json` or
 * `data/hand-written-bot-reach.json`), never on the lockfile's `botReach`:
 * the lockfile plays the compiled twin, which is not what ships. A playable
 * card with no such verdict is `untested` — counted apart, never as complete.
 */
import type {
    CorpusBotGap,
    CorpusCoverage,
    CoverageCounts,
} from "../../convex/corpusCoverage";
import type { FormatId } from "../../convex/formatAdmission";

export const CORPUS_COVERAGE_PATH = "data/corpus-coverage.json";
export const CORPUS_BOT_GAPS_PATH = "data/corpus-bot-gaps.json";

/** The Formats whose card pool is a per-card legality list, as the page shows
 *  them. The key is `data/oracle-legality.json`'s. */
export const COVERAGE_FORMATS = [
    "standard",
    "pioneer",
    "modern",
    "premodern",
    "legacy",
    "vintage",
] as const satisfies readonly FormatId[];

export interface BotVerdict {
    readonly outcome: string;
    readonly cause?: string;
}

/** An Oracle Lockfile row, as far as the counts need it. */
export interface CoverageCard {
    readonly oracleId: string;
    readonly name: string;
    /** Absent for a card no real Format's pool holds: a token or a joke card
     *  may share a legal card's name, and must not be counted as it. */
    readonly poolIn?: readonly string[];
    readonly botReach?: string;
    readonly botGap?: string;
    readonly botStale?: boolean;
}

export interface CoverageInputs {
    readonly corpusUpdatedAt: string;
    readonly cards: readonly CoverageCard[];
    /** Oracle ids whose hand-written definition ships. */
    readonly handWritten: ReadonlySet<string>;
    /** Oracle ids whose compiled definition can ship. */
    readonly compiled: ReadonlySet<string>;
    /** Verdicts measured on the hand-written definition, by oracle id. */
    readonly handWrittenVerdicts: ReadonlyMap<string, BotVerdict>;
    /** Format → the names in its pool. */
    readonly legality: Readonly<
        Record<(typeof COVERAGE_FORMATS)[number], readonly string[]>
    >;
}

type State = "grammar" | "handWritten" | "botGap" | "untested" | "unplayable";

const GAP_SEPARATOR = " › ";

function verdictOf(
    card: CoverageCard,
    inputs: CoverageInputs
): BotVerdict | undefined {
    if (inputs.handWritten.has(card.oracleId))
        return inputs.handWrittenVerdicts.get(card.oracleId);
    if (card.botReach === undefined || card.botStale) return undefined;
    const cause = card.botGap?.split(GAP_SEPARATOR)[0];
    return {
        outcome: card.botReach,
        ...(cause === undefined ? {} : { cause }),
    };
}

function stateOf(card: CoverageCard, inputs: CoverageInputs): State {
    const byHand = inputs.handWritten.has(card.oracleId);
    if (!byHand && !inputs.compiled.has(card.oracleId)) return "unplayable";
    const verdict = verdictOf(card, inputs);
    if (verdict === undefined) return "untested";
    if (verdict.outcome !== "played") return "botGap";
    return byHand ? "handWritten" : "grammar";
}

export function buildCorpusCoverage(inputs: CoverageInputs): {
    readonly coverage: CorpusCoverage;
    readonly botGaps: CorpusBotGap[];
} {
    const empty = () => ({
        cards: 0,
        grammar: 0,
        handWritten: 0,
        botGap: 0,
        untested: 0,
    });
    const pools = COVERAGE_FORMATS.map((format) => ({
        format,
        names: new Set(inputs.legality[format]),
        counts: empty(),
    }));
    const total = empty();
    const botGaps: CorpusBotGap[] = [];
    for (const card of inputs.cards) {
        const state = stateOf(card, inputs);
        const inPools =
            card.poolIn === undefined
                ? []
                : pools.filter((p) => p.names.has(card.name));
        for (const counts of [total, ...inPools.map((p) => p.counts)]) {
            counts.cards += 1;
            if (state !== "unplayable") counts[state] += 1;
        }
        if (state !== "botGap") continue;
        botGaps.push({
            oracleId: card.oracleId,
            name: card.name,
            source: inputs.handWritten.has(card.oracleId)
                ? "hand-written"
                : "grammar",
            cause: verdictOf(card, inputs)?.cause ?? "unknown",
            formats: inPools.map((p) => p.format),
        });
    }
    botGaps.sort(
        (a, b) =>
            a.name.localeCompare(b.name, "en") ||
            (a.oracleId < b.oracleId ? -1 : 1)
    );
    return {
        coverage: {
            corpusUpdatedAt: inputs.corpusUpdatedAt,
            total: total satisfies CoverageCounts,
            formats: pools.map((p) => ({ format: p.format, ...p.counts })),
        },
        botGaps,
    };
}

export function serializeCoverage(coverage: CorpusCoverage): string {
    return JSON.stringify(coverage, null, 4) + "\n";
}

/** One row per line, so a card changing verdict is one changed line. */
export function serializeCorpusBotGaps(rows: readonly CorpusBotGap[]): string {
    if (rows.length === 0) return "[]\n";
    return `[\n${rows.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n]\n`;
}
