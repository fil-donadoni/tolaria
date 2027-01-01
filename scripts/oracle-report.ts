#!/usr/bin/env bun
/**
 * `bun run oracle:report` — the per-format state of the Oracle compiler.
 *
 * Reads the LOCKFILE, never the corpus. That is deliberate: the lockfile is the
 * committed artefact, so the report is reproducible on a clean checkout with no
 * network and no 24 MB cache, and two people quoting a number are quoting the
 * same run (PRD #2693 user story 6).
 *
 * Usage:
 *   bun scripts/oracle-report.ts               # per-format table + corpus Grammar Gaps
 *   bun scripts/oracle-report.ts --gaps 50     # more of the ranked backlog
 *   bun scripts/oracle-report.ts --set apc     # Grammar Gaps ranked for one set
 *   bun scripts/oracle-report.ts --pool premodern  # … for one format pool
 *   bun scripts/oracle-report.ts --target vintage-cube
 *                                  # … for one REGISTERED Target (data/targets.json):
 *                                  # a deck list or a name list, not just a set
 *   bun scripts/oracle-report.ts --decks       # per-deck, per-card state (M1),
 *                                  # Tier 1 lists + the pinned metagame import
 *   bun scripts/oracle-report.ts --targets [<id>] [--bot-reach <path>]
 *                                  # every registered Target List (data/targets.json),
 *                                  # card by card in its coverage state, + playable,
 *                                  # + `completed: yes/no` — the v1 gate's three
 *                                  # clauses (ADR 0143), the third read from the
 *                                  # committed Bot Reach Findings report
 *                                  # (data/bot-reach-findings.json, issue #4175) by
 *                                  # default — no flag needed; `--bot-reach <path>`
 *                                  # points at a narrowed local run's own
 *                                  # `bun scripts/target-bot-reach.ts --findings <path>`
 *                                  # output instead (absent: bot-play is red, unproved)
 *   bun scripts/oracle-report.ts --families [50] [--set apc | --pool premodern | --target <id>]
 *                                  # the backlog by Clause Family (ADR 0152) in place
 *                                  # of gap key: cards a family compiles (every gap
 *                                  # in it) and refuses, its forms, one example
 *   bun scripts/oracle-report.ts --gap "<key or substring>" [--set apc | --pool premodern]
 *                                  # ONE Grammar Gap, card by card: every refused
 *                                  # line, sole-gap cards (the ones the rule
 *                                  # graduates) first — /grammar-rule's input
 *   bun scripts/oracle-report.ts --frames [--format premodern] [--tail 3]
 *                                  # ONE table of what the grammar lacks, by class
 *                                  # (frame / composition head / argument class /
 *                                  # cost / keyword / layout / card-level), Op-keyed
 *                                  # frames; add `--delta [<ref>]` for per-row
 *                                  # movement against <ref>'s lockfile, or
 *                                  # `--write docs/reports/frame-backlog-<date>.md`
 *                                  # for a dated snapshot (hand-triggered)
 *   bun scripts/oracle-report.ts --delta [<ref>]
 *                                  # ready delta per set + corpus against
 *                                  # <ref>'s lockfile (default: origin/<base>)
 *
 * `--set` reads `data/json/<SET>.json` (MTGJSON, committed like the rest of
 * that directory — the file `/new-set` already reads) for the set's oracle
 * ids; `--pool` reads the lockfile's own `poolIn`. Both are offline.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { REPORTED_FORMATS, readCorpus } from "./oracle-corpus";
import { poolOracleIds } from "./oracle-compile";
import { parseLockfile, type Lockfile } from "./lib/oracle-lockfile";
import { deriveCounts, deriveFormats } from "./lib/oracle-tally";
import {
    FINDINGS_PATH,
    parseFindings,
    type FindingsArtifact,
} from "./lib/oracle-bot-reach";
import { ORIGIN_BASE } from "./lib/branches";
import {
    definitionMoved,
    formatDefinitionMoved,
    formatReadyDelta,
    formatReadySample,
    formatVerdictDelta,
    sampleNewlyReady,
    readyDelta,
    verdictDelta,
    type SetMembership,
} from "./lib/oracle-ready-delta";
import {
    CARD_LEVEL,
    findGapKeys,
    gapCards,
    poolTarget,
    rankClauseFamilies,
    rankGrammarGaps,
    setTargetFromMtgjson,
    type RankedFamily,
    type RankedGap,
} from "./lib/grammar-gaps";
import {
    modernDeckLine,
    MODERN_METAGAME_DECKS_PATH,
    PIONEER_METAGAME_DECKS_PATH,
    STANDARD_METAGAME_DECKS_PATH,
    LEGACY_METAGAME_DECKS_PATH,
    VINTAGE_METAGAME_DECKS_PATH,
    PAUPER_METAGAME_DECKS_PATH,
    readTier1Decks,
    summaryLine,
    tier1Reports,
    TIER1_DECKS_PATH,
    type DeckCardRow,
    type DeckCardState,
    PLAYABLE_STATES,
} from "./lib/tier1-decks";
import {
    readMetagameDecks,
    readModernMetagameDecks,
    readPioneerMetagameDecks,
    readStandardMetagameDecks,
    readLegacyMetagameDecks,
    readVintageMetagameDecks,
    readPauperMetagameDecks,
    type MetagameDeckFile,
} from "./premodern-metagame-import";
import {
    COVERAGE_STATES,
    readTargetRegistry,
    resolveContext,
    resolveTarget,
    targetCoverage,
    TARGETS_PATH,
    type CoverageContext,
    type TargetCoverage,
} from "./lib/targets";
import { buildCoverageContext, closureOracleIds } from "./lib/coverage-context";
import {
    formatCompletion,
    mustCoveredCards,
    targetCompleted,
    type BotPlayCard,
    type BotPlayUnavailable,
    type BotPlayVerdicts,
} from "./lib/target-completed";
import { corpusNameIndex } from "./lib/card-names";
import {
    buildFrameBacklog,
    formatFrameBacklog,
    formatFrameDelta,
    frameBacklogDelta,
} from "./lib/frame-backlog";
import { EFFECT_OP_REGISTRY } from "../convex/cards/mechanicsRegistry";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const LOCKFILE_PATH = join(ROOT, "data", "oracle-compiled.json");

function pct(n: number, total: number): string {
    return total === 0
        ? "  0.0%"
        : `${((n / total) * 100).toFixed(1).padStart(5)}%`;
}

const BLOCKER_COLUMN = 54;

/** `unparsed  3x  Gempalm Incinerator   Cycling {2}{R} (…)` */
function cardLine(card: DeckCardRow): string {
    const slot = card.slot === "both" ? " (main+side)" : "";
    const head =
        `  ${card.state.padEnd(11)}${`${card.copies}x`.padStart(3)}  ` +
        `${card.name}${slot}`;
    if (card.blocker === undefined) return head;
    const blocker =
        card.blocker.length > 60
            ? `${card.blocker.slice(0, 57)}...`
            : card.blocker;
    return `${head.padEnd(BLOCKER_COLUMN)}${blocker}`;
}

/**
 * The per-deck section (PRD #2693 user story 8): M1's "done" as a checklist,
 * one line per card, so a deck that is not 100% names exactly what is missing.
 */
function reportDecks(lock: ReturnType<typeof parseLockfile>): void {
    const file = readTier1Decks(ROOT);
    const reports = tier1Reports(file, lock, poolOracleIds());

    process.stdout.write(
        `\nPremodern Tier 1 — per-deck card state\n` +
            `lists supplied by the ${file.source.supplier} ${file.source.suppliedOn}, ` +
            `stored verbatim in ${TIER1_DECKS_PATH}\n\n`
    );
    for (const report of reports) {
        process.stdout.write(`${summaryLine(report)}\n`);
    }

    const presets = file.shippedPresets
        .map((p) => `${p.slug} (${p.name})`)
        .join(", ");
    process.stdout.write(
        `\nAlready shipped as Preset Decks, every card hand-written by construction: ${presets}\n` +
            `Their lists live in the \`presetDecks\` table (ADR 0033) and are referenced by slug only —\n` +
            `copying them here would be a second source of truth for a deck an Admin can edit.\n`
    );

    for (const report of reports) {
        process.stdout.write(
            `\n${`${report.slug} — ${report.name}`.padEnd(BLOCKER_COLUMN)}` +
                `${report.playable}/${report.total} ready\n`
        );
        for (const card of report.cards) {
            process.stdout.write(`${cardLine(card)}\n`);
        }
    }
    process.stdout.write("\n");
}

/**
 * The metagame section (issue #3855): the same per-card checklist as the
 * Tier 1 section, over the 25 pinned mtgtop8 archetype lists, plus the
 * UNIQUE-CARD UNION and its ready percentage — the v1 exit threshold's
 * denominator (roadmap map #3846).
 */
function reportMetagame(lock: ReturnType<typeof parseLockfile>): void {
    const file = readMetagameDecks(ROOT);
    const reports = tier1Reports(file, lock, poolOracleIds());

    process.stdout.write(
        `\nPremodern metagame — per-deck card state\n` +
            `25 archetypes pinned from ${file.source.supplier}, stored in data/premodern-metagame-decks.json ` +
            `(provenance: data/premodern-metagame-decks.pin.json)\n\n`
    );
    for (const report of reports) {
        process.stdout.write(`${summaryLine(report)}\n`);
    }

    const union = new Map<string, DeckCardState>();
    for (const report of reports) {
        for (const card of report.cards) union.set(card.oracleId, card.state);
    }
    const unionCounts: Record<DeckCardState, number> = {
        ours: 0,
        ready: 0,
        quarantine: 0,
        unparsed: 0,
    };
    for (const state of union.values()) unionCounts[state] += 1;
    const unionPlayable = PLAYABLE_STATES.reduce(
        (sum, s) => sum + unionCounts[s],
        0
    );
    process.stdout.write(
        `\nunique-card union: ${union.size} cards, ${unionPlayable} ready ` +
            `(${pct(unionPlayable, union.size).trim()}) — ` +
            `${unionCounts.ours} ours, ${unionCounts.ready} ready, ` +
            `${unionCounts.quarantine} quarantine, ${unionCounts.unparsed} unparsed\n`
    );

    for (const report of reports) {
        process.stdout.write(
            `\n${`${report.slug} — ${report.name}`.padEnd(BLOCKER_COLUMN)}` +
                `${report.playable}/${report.total} ready\n`
        );
        for (const card of report.cards) {
            process.stdout.write(`${cardLine(card)}\n`);
        }
    }
    process.stdout.write("\n");
}

/**
 * An owner-supplied metagame section (Modern: issue #8454, PRD #8445;
 * Pioneer; Standard): one row per archetype over its 60 + 15 lists, beside the
 * premodern tables.
 */
function reportOwnerMetagame(
    lock: ReturnType<typeof parseLockfile>,
    label: string,
    file: MetagameDeckFile,
    path: string
): void {
    const reports = tier1Reports(file, lock, poolOracleIds());

    process.stdout.write(
        `\n${label} metagame — per-archetype playable copies (main of 60, side of 15, of 75 — the Preset Deck gate)\n` +
            `${file.decks.length} archetypes from ${file.source.supplier}, stored in ${path}\n\n`
    );
    file.decks.forEach((deck, i) => {
        process.stdout.write(`${modernDeckLine(deck, reports[i])}\n`);
    });
    process.stdout.write("\n");
}

/** Every COMMITTED MTGJSON set (`data/json/<SET>.json`), by oracle id — an
 *  untracked snapshot in the working tree would make the rows depend on the
 *  checkout. */
function vendoredSets(): SetMembership[] {
    return execFileSync("git", ["ls-files", "--", "data/json/*.json"], {
        cwd: ROOT,
        encoding: "utf8",
    })
        .split("\n")
        .filter((file) => file.endsWith(".json"))
        .sort()
        .map((file) => {
            const set = JSON.parse(readFileSync(join(ROOT, file), "utf8")) as {
                data: {
                    code: string;
                    cards: { identifiers?: { scryfallOracleId?: string } }[];
                };
            };
            const oracleIds = new Set<string>();
            for (const card of set.data.cards) {
                const id = card.identifiers?.scryfallOracleId;
                if (id !== undefined) oracleIds.add(id);
            }
            return { code: set.data.code, oracleIds };
        });
}

/** `  gap-pending   12: Name, Name, …` */
function coverageLines(coverage: TargetCoverage): string {
    const head =
        `${coverage.id}  (${coverage.kind}` +
        (coverage.priority === undefined
            ? ""
            : `, priority ${coverage.priority}`) +
        (coverage.enforced ? ", enforced" : "") +
        `)  ${coverage.total} cards\n` +
        (coverage.completion === "ready"
            ? // A `ready` Target counts no hand-written card (issue #4519).
              `  ${"ready".padEnd(12)}${`${coverage.byState.ready.length}/${coverage.total}`.padStart(12)}  ` +
              `${pct(coverage.byState.ready.length, coverage.total).trim()} — every card must be ready, the completion mode of this Target\n`
            : coverage.completion === "closed-tail"
              ? // Only the hand-written cards the row lists count (issue #6085).
                `  ${"playable".padEnd(12)}${`${coverage.total - coverage.outsideTail.length}/${coverage.total}`.padStart(12)}  ` +
                `${pct(coverage.total - coverage.outsideTail.length, coverage.total).trim()} — ready or in \`closedTail\`, the completion mode of this Target\n`
              : `  ${"playable".padEnd(12)}${`${coverage.playable}/${coverage.total}`.padStart(12)}  ` +
                `${pct(coverage.playable, coverage.total).trim()} — ready or hand-written, the v1 gate\n`);
    const states = COVERAGE_STATES.map((state) => {
        const names = coverage.byState[state];
        return (
            `  ${state.padEnd(12)}${String(names.length).padStart(12)}` +
            (names.length === 0 ? "" : `: ${names.join(", ")}`)
        );
    }).join("\n");
    const migrable =
        coverage.migrable.length === 0
            ? "none"
            : coverage.migrable.map((m) => `${m.name} (${m.why})`).join("; ");
    // Why each card is unclaimed, by the kind of claim it lacks — the
    // difference between "the grammar owes an issue" and "nobody decided".
    const lacking = new Map<string, number>();
    for (const { why } of coverage.unclaimed) {
        const kind = /`(grammar|mechanic|scenario)` claim/.exec(why)?.[1];
        const bucket = kind === undefined ? "hand-tail" : kind;
        lacking.set(bucket, (lacking.get(bucket) ?? 0) + 1);
    }
    const unclaimedWhy =
        lacking.size === 0
            ? ""
            : `  unclaimed, by the claim missing: ${[...lacking]
                  .map(([kind, n]) => `${kind} ${n}`)
                  .join(", ")}\n`;
    const closure =
        coverage.closureCompiles.length === 0
            ? "none"
            : coverage.closureCompiles.join(", ");
    return (
        `${head}${states}\n${unclaimedWhy}` +
        `  hand-tail cards now migrable: ${migrable}\n` +
        `  closure cards whose Oracle text now compiles — compare behaviour by hand: ${closure}\n`
    );
}

/**
 * The Bot Reach Findings report (issue #4175, ADR 0141 § 4) grouped by Target
 * id — the committed artifact by default (`data/bot-reach-findings.json`, no
 * flag needed), or one `--bot-reach <path>` names, in the SAME schema: a
 * narrowed local run's `--findings <path>` output (`target-bot-reach.ts`),
 * never the legacy `--json` per-Target report that script's own header calls
 * "unrelated to the artifact".
 */
function readFindingsReport(path: string): Record<string, BotPlayCard[]> {
    let parsed: unknown;
    try {
        parsed = parseFindings(readFileSync(path, "utf8"));
    } catch (err) {
        process.stderr.write(
            `oracle:report --bot-reach — cannot read ${path}: ${(err as Error).message}\n`
        );
        process.exit(1);
    }
    const findings = (parsed as Partial<FindingsArtifact> | null)?.findings;
    if (!Array.isArray(findings)) {
        process.stderr.write(
            `oracle:report --bot-reach — ${path} has no \`findings\`; it is the output of ` +
                "`bun run bot:reach` or `bun scripts/target-bot-reach.ts --target <id> --findings <path>`\n"
        );
        process.exit(1);
    }
    const perTarget: Record<string, BotPlayCard[]> = {};
    for (const row of findings) {
        const card: BotPlayCard = {
            name: row.name,
            outcome: row.outcome,
            ...(row.gap !== undefined ? { gap: row.gap } : {}),
        };
        for (const id of row.targets ?? []) (perTarget[id] ??= []).push(card);
    }
    return perTarget;
}

/**
 * The Bot-play verdicts of one Target for the v1 gate's third clause: the
 * report's cards plus the names a `must` Test Position covers. The blade
 * registry loads only when a report was supplied — a report with no registry
 * would read every `never-chosen` card as uncovered.
 */
async function botPlayVerdicts(
    report: Record<string, BotPlayCard[]> | undefined,
    reportPath: string | undefined,
    id: string
): Promise<BotPlayVerdicts | BotPlayUnavailable> {
    if (report === undefined)
        return {
            missing:
                `${FINDINGS_PATH} is missing — run \`bun run bot:reach\` to ` +
                "produce it, or pass `--bot-reach <path>` to a narrowed local run's own report",
        };
    const cards = report[id];
    if (!Array.isArray(cards))
        return {
            missing: `${reportPath} carries no verdicts for Target \`${id}\` — it was not among the Targets \`bot:reach\` measured (pass --target ${id} to it)`,
        };
    const { BLADE_SCENARIOS } = await import("../convex/gre/ai/blade/registry");
    return { cards, mustCovered: mustCoveredCards(BLADE_SCENARIOS) };
}

/**
 * The Target List section (issue #3867): every registered Target, every card
 * in exactly one coverage state, by name — reporting only; `check:targets`
 * turns `unclaimed` red. Each Target ends with its `completed:` verdict
 * (issue #4208, ADR 0143 § The v1 gate).
 */
async function reportTargets(
    lock: Lockfile,
    only: string | undefined
): Promise<void> {
    const registry = readTargetRegistry(ROOT);
    const rows =
        only === undefined
            ? registry.targets
            : registry.targets.filter((row) => row.id === only);
    if (rows.length === 0) {
        process.stderr.write(
            `oracle:report — no Target \`${only}\` in ${TARGETS_PATH} (one of: ` +
                `${registry.targets.map((row) => row.id).join(", ")})\n`
        );
        process.exit(1);
    }
    const resolve = resolveContext(ROOT, lock);
    let ctx: CoverageContext;
    try {
        ctx = buildCoverageContext(ROOT, lock, registry, resolve);
    } catch (err) {
        process.stderr.write(
            `oracle:report --targets — ${(err as Error).message}\n`
        );
        process.exit(1);
    }
    const committedFindings = join(ROOT, FINDINGS_PATH);
    const botReachPath =
        flag("--bot-reach") ??
        (existsSync(committedFindings) ? committedFindings : undefined);
    const botReport =
        botReachPath === undefined
            ? undefined
            : readFindingsReport(botReachPath);
    process.stdout.write(
        `\nTarget Lists — ${TARGETS_PATH}, hand-tail floor ${registry.handTailFloor} corpus cards\n` +
            `states: ${COVERAGE_STATES.join(", ")}; playable is a separate figure; ` +
            `check:targets reds only the enforced Targets\n\n`
    );
    for (const row of rows) {
        const coverage = targetCoverage(resolveTarget(row, resolve), ctx);
        const completion = targetCompleted(
            coverage,
            await botPlayVerdicts(botReport, botReachPath, row.id)
        );
        process.stdout.write(
            `${coverageLines(coverage)}${formatCompletion(completion)}\n`
        );
    }
}

function reportDelta(
    lock: ReturnType<typeof parseLockfile>,
    ref: string
): void {
    const baseline = parseLockfile(
        execFileSync("git", ["show", `${ref}:data/oracle-compiled.json`], {
            cwd: ROOT,
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
        })
    );
    const rows = readyDelta(baseline.cards, lock.cards, vendoredSets());
    process.stdout.write(`\n${formatReadyDelta(rows, ref)}`);
    const corpus = rows[rows.length - 1]!;
    if (corpus.lost.length > 0)
        process.stdout.write(
            `\nno longer ready (${corpus.lost.length}): ${corpus.lost.join(", ")}\n`
        );
    process.stdout.write(
        `\n${formatVerdictDelta(verdictDelta(baseline.cards, lock.cards))}\n`
    );
    process.stdout.write(
        `\n${formatDefinitionMoved(definitionMoved(baseline.cards, lock.cards))}`
    );
    const sampleAt = process.argv.indexOf("--sample");
    if (sampleAt !== -1) {
        const raw = process.argv[sampleAt + 1];
        const n = raw === undefined || raw.startsWith("--") ? 15 : Number(raw);
        if (!Number.isInteger(n) || n < 1) {
            console.error("--sample takes a positive integer");
            process.exit(2);
        }
        const mergeBase = execFileSync("git", ["merge-base", "HEAD", ref], {
            cwd: ROOT,
            encoding: "utf8",
        }).trim();
        const was = new Set(
            baseline.cards
                .filter((c) => c.state === "ready")
                .map((c) => c.oracleId)
        );
        const fresh = lock.cards.filter(
            (c) => c.state === "ready" && !was.has(c.oracleId)
        );
        const picked = new Set(
            sampleNewlyReady(
                fresh.map((c) => c.name),
                n,
                mergeBase
            )
        );
        const texts = oracleTexts(
            new Set(
                fresh.filter((c) => picked.has(c.name)).map((c) => c.oracleId)
            )
        );
        process.stdout.write(
            `\n${formatReadySample(
                fresh
                    .filter((c) => picked.has(c.name))
                    .sort((a, b) => (a.name < b.name ? -1 : 1))
                    .map((c) => ({
                        name: c.name,
                        text:
                            texts.get(c.oracleId) ??
                            "(Oracle text not in the corpus)",
                        definition: c.definition,
                    }))
            )}`
        );
    }
}

/** Oracle text by oracle id, from the corpus the compiler reads (every face). */
function oracleTexts(ids: ReadonlySet<string>): Map<string, string> {
    const out = new Map<string, string>();
    for (const c of readCorpus()) {
        if (!ids.has(c.oracleId)) continue;
        const faces = c.faces ?? [c];
        out.set(
            c.oracleId,
            faces
                .map(
                    (f) =>
                        (faces.length > 1 ? `${f.name}\n` : "") + f.oracleText
                )
                .join("\n//\n")
        );
    }
    return out;
}

/** `--flag value`, or `undefined` when the flag is absent. */
function flag(name: string): string | undefined {
    const at = process.argv.indexOf(name);
    if (at === -1) return undefined;
    const value = process.argv[at + 1];
    // A flag with no value must not fall back to a corpus run: the reader
    // would take the corpus ranking for the Target they named.
    if (value === undefined || value.startsWith("--")) {
        process.stderr.write(`oracle:report — ${name} needs a value\n`);
        process.exit(1);
    }
    return value;
}

interface Target {
    readonly label: string;
    readonly ids: ReadonlySet<string>;
}

/** The Target named on the command line, or `null` for the corpus. */
function readTarget(lock: Lockfile): Target | null {
    const set = flag("--set");
    const pool = flag("--pool");
    const registered = flag("--target");
    const named = [set, pool, registered].filter((v) => v !== undefined);
    if (named.length > 1) {
        process.stderr.write(
            "oracle:report — pass one of --set, --pool, --target\n"
        );
        process.exit(1);
    }
    if (set !== undefined) {
        const code = set.toUpperCase();
        const path = join(ROOT, "data", "json", `${code}.json`);
        if (!existsSync(path)) {
            process.stderr.write(
                `data/json/${code}.json missing — fetch it: curl -s -A "Mozilla/5.0" ` +
                    `-o data/json/${code}.json https://mtgjson.com/api/v5/${code}.json\n`
            );
            process.exit(1);
        }
        const ids = setTargetFromMtgjson(
            JSON.parse(readFileSync(path, "utf8"))
        );
        return { label: `set ${code}`, ids };
    }
    if (pool !== undefined) {
        if (!(REPORTED_FORMATS as readonly string[]).includes(pool)) {
            process.stderr.write(
                `oracle:report — unknown pool "${pool}" (one of: ${REPORTED_FORMATS.join(", ")})\n`
            );
            process.exit(1);
        }
        return { label: `${pool} pool`, ids: poolTarget(lock, pool) };
    }
    if (registered !== undefined) {
        // A registered Target — a deck list or a name list (the premodern
        // metagame, the Vintage Cube). `--targets` renders its COVERAGE; this
        // is the same cards as the RANKING Target, so `/new-set` can roll out
        // a pool that is not a set (issue #3835, wayfinder issue #3846).
        const registry = readTargetRegistry(ROOT);
        const row = registry.targets.find((t) => t.id === registered);
        if (row === undefined) {
            process.stderr.write(
                `oracle:report — no Target \`${registered}\` in ${TARGETS_PATH} (one of: ` +
                    `${registry.targets.map((t) => t.id).join(", ")})\n`
            );
            process.exit(1);
        }
        const cards = resolveTarget(row, resolveContext(ROOT, lock)).cards;
        return {
            label: `Target ${row.id}`,
            ids: new Set(cards.map((c) => c.oracleId)),
        };
    }
    return null;
}

/** `set APC — 143 cards: 12 ready, 3 quarantine, 128 unparsed` */
function reportTargetState(lock: Lockfile, target: Target): void {
    const counts = { ready: 0, quarantine: 0, unparsed: 0 };
    let found = 0;
    for (const card of lock.cards) {
        if (!target.ids.has(card.oracleId)) continue;
        found += 1;
        counts[card.state] += 1;
    }
    const missing = target.ids.size - found;
    process.stdout.write(
        `\n${target.label} — ${found} cards: ${counts.ready} ready (${pct(counts.ready, found).trim()}), ` +
            `${counts.quarantine} quarantine, ${counts.unparsed} unparsed\n` +
            (missing > 0
                ? `(${missing} oracle id(s) of the Target are not in the pinned corpus)\n`
                : "")
    );
}

const SHAPE_WIDTH = 78;

/** One printed line: a modal's bullets would break the table's rows. */
function clip(text: string, width: number): string {
    const line = text.replace(/\s*\n\s*/g, " ");
    return line.length > width ? `${line.slice(0, width - 3)}...` : line;
}

/**
 * The ranked backlog. Each gap prints on three lines: counts and attribution,
 * the unconsumed span's shape, and one real line that fails there.
 */
function reportGaps(
    ranked: readonly RankedGap[],
    count: number,
    targetLabel: string | null
): void {
    const shown = ranked.slice(0, count);
    process.stdout.write(
        `\nTop ${shown.length} of ${ranked.length} Grammar Gaps` +
            (targetLabel === null
                ? " across the corpus"
                : ` for the ${targetLabel}, corpus count beside each`) +
            ` (the grammar backlog)\n` +
            `compiles = cards that compile the day this rule lands (it is their only gap); refuses = cards it refuses\n\n`
    );
    const head =
        targetLabel === null
            ? `${"rank".padStart(4)}  ${"compiles".padStart(8)} ${"refuses".padStart(7)}  slot › sub-grammar\n`
            : `${"rank".padStart(4)}  ${"compiles".padStart(8)} ${"refuses".padStart(7)}  ` +
              `${"corpus c/r".padStart(11)}  slot › sub-grammar\n`;
    process.stdout.write(head);
    shown.forEach((gap, i) => {
        const where = [gap.slot, ...gap.path].join(" › ");
        const counts =
            `${String(i + 1).padStart(4)}  ${String(gap.target.compiles).padStart(8)} ` +
            `${String(gap.target.refuses).padStart(7)}  ` +
            (targetLabel === null
                ? ""
                : `${`${gap.corpus.compiles}/${gap.corpus.refuses}`.padStart(11)}  `);
        // A card-level gap has no span: its "shape" is the refusal's reason.
        const shapeLabel = gap.slot === CARD_LEVEL ? "why:" : "span:";
        process.stdout.write(
            `${counts}${where}\n` +
                `${"".padStart(6)}${shapeLabel} ${clip(gap.shape, SHAPE_WIDTH)}\n` +
                `${"".padStart(6)}e.g.: ${clip(`${gap.example.card} — ${gap.example.line}`, SHAPE_WIDTH)}\n`
        );
    });
    process.stdout.write("\n");
}

/**
 * The ranked backlog by Clause Family (`--families`, ADR 0152 § 1), in the
 * gap table's layout: counts and slot path, the folded head, one real line.
 * `forms` is the family's distinct gap keys across the corpus — what a cut
 * pays a golden fixture each for (§ 3).
 */
function reportFamilies(
    ranked: readonly RankedFamily[],
    count: number,
    targetLabel: string | null
): void {
    const shown = ranked.slice(0, count);
    process.stdout.write(
        `\nTop ${shown.length} of ${ranked.length} Clause Families` +
            (targetLabel === null
                ? " across the corpus"
                : ` for the ${targetLabel}, corpus count beside each`) +
            ` (the grammar backlog by missing construct)\n` +
            `compiles = cards every one of whose gaps is in the family; refuses = cards it refuses; ` +
            `forms = its distinct gap keys in the corpus\n\n`
    );
    process.stdout.write(
        `${"rank".padStart(4)}  ${"compiles".padStart(8)} ${"refuses".padStart(7)}  ` +
            (targetLabel === null ? "" : `${"corpus c/r".padStart(11)}  `) +
            `${"forms".padStart(5)}  slot › sub-grammar\n`
    );
    shown.forEach((family, i) => {
        const where = [family.slot, ...family.path].join(" › ");
        const counts =
            `${String(i + 1).padStart(4)}  ${String(family.target.compiles).padStart(8)} ` +
            `${String(family.target.refuses).padStart(7)}  ` +
            (targetLabel === null
                ? ""
                : `${`${family.corpus.compiles}/${family.corpus.refuses}`.padStart(11)}  `) +
            `${String(family.forms).padStart(5)}  `;
        // A card-level family has no head: its label is the refusal's reason.
        const headLabel = family.slot === CARD_LEVEL ? "why:" : "head:";
        process.stdout.write(
            `${counts}${where}\n` +
                `${"".padStart(6)}${headLabel} ${clip(family.head, SHAPE_WIDTH)}\n` +
                `${"".padStart(6)}e.g.: ${clip(`${family.example.card} — ${family.example.line}`, SHAPE_WIDTH)}\n`
        );
    });
    process.stdout.write("\n");
}

/** `--gaps N` or `--families N`: how many rows, default 20. */
function rowCount(flagName: string): number {
    const at = process.argv.indexOf(flagName);
    const requested = at === -1 ? NaN : Number(process.argv[at + 1]);
    return Number.isFinite(requested) && requested > 0 ? requested : 20;
}

/**
 * One Grammar Gap, card by card (`--gap`, issue #3834): the evidence a Grammar
 * Rule is written against. An ambiguous query prints the candidate keys and
 * exits 1 — picking the first match would hand the reader someone else's gap.
 */
function reportGapCards(
    lock: Lockfile,
    query: string,
    target: Target | null
): void {
    const keys = findGapKeys(lock, query);
    if (keys.length !== 1) {
        process.stderr.write(
            keys.length === 0
                ? `oracle:report --gap — no Grammar Gap key contains "${query}"\n`
                : `oracle:report --gap — "${query}" names ${keys.length} gaps; pass one key:\n` +
                      keys.map((k) => `  ${k}\n`).join("")
        );
        process.exit(1);
    }
    const key = keys[0]!;
    const cards = gapCards(lock, key, target?.ids ?? null);
    const tally = (rows: readonly (typeof cards)[number][]) =>
        `${rows.filter((c) => c.sole).length} compile / ${rows.length} refuse`;
    const inTarget = cards.filter((c) => c.inTarget);
    process.stdout.write(
        `\nGrammar Gap: ${key}\n` +
            (target === null
                ? `corpus: ${tally(cards)}\n`
                : `${target.label}: ${tally(inTarget)} · corpus: ${tally(cards)}\n`) +
            `compile = the gap is the card's only one (the rule alone graduates it)\n\n`
    );
    for (const card of cards) {
        const mark = `${card.sole ? "compile" : "refuse "}${target !== null && card.inTarget ? " *" : "  "}`;
        process.stdout.write(`${mark}  ${card.name} — ${card.line}\n`);
    }
    if (target !== null) process.stdout.write(`\n* = in the ${target.label}\n`);
}

/** The compiled lockfile at `ref`, from git. */
function lockfileAt(ref: string): Lockfile {
    return parseLockfile(
        execFileSync("git", ["show", `${ref}:data/oracle-compiled.json`], {
            cwd: ROOT,
            encoding: "utf8",
            maxBuffer: 256 * 1024 * 1024,
        })
    );
}

/** `--frames`: the frame backlog table, its `--delta`, or a `--write` snapshot. */
function reportFrames(lock: Lockfile): void {
    const format = process.argv.includes("--format")
        ? flag("--format")!
        : "premodern";
    const tailArg = process.argv.includes("--tail")
        ? Number(flag("--tail"))
        : 3;
    const tail = Number.isFinite(tailArg) && tailArg >= 1 ? tailArg : 3;
    const ops = new Set(EFFECT_OP_REGISTRY.map((r) => r.op));
    const backlog = (l: Lockfile) =>
        buildFrameBacklog(l, ops, poolTarget(l, format), format);
    const now = backlog(lock);
    const deltaAt = process.argv.indexOf("--delta");
    let text: string;
    if (deltaAt !== -1) {
        const arg = process.argv[deltaAt + 1];
        const ref =
            arg === undefined || arg.startsWith("--") ? ORIGIN_BASE : arg;
        text = formatFrameDelta(
            frameBacklogDelta(backlog(lockfileAt(ref)), now),
            format,
            ref
        );
    } else text = formatFrameBacklog(now, tail);
    process.stdout.write(`\n${text}\n`);
    const out = flag("--write");
    if (out !== undefined) {
        const path = join(ROOT, out);
        mkdirSync(dirname(path), { recursive: true });
        const day = new Date().toISOString().slice(0, 10);
        writeFileSync(
            path,
            `# Frame backlog — ${day}\n\n` +
                `Generated by \`bun run oracle:report --frames --format ${format} --tail ${tail}\` ` +
                `on the committed compiled state (grammar ${lock.header.grammarVersion}). ` +
                `A hand-triggered snapshot, not a derived artefact.\n\n` +
                `\`\`\`text\n${text.replace(/\bCR (?=\d)/g, "rule ")}\`\`\`\n`
        );
    }
}

async function main(): Promise<void> {
    if (!existsSync(LOCKFILE_PATH)) {
        process.stderr.write(
            "data/oracle-compiled.json missing — run: bun run oracle:compile\n"
        );
        process.exit(1);
    }
    const lock = parseLockfile(readFileSync(LOCKFILE_PATH, "utf8"));
    if (process.argv.includes("--decks")) {
        reportDecks(lock);
        reportMetagame(lock);
        reportOwnerMetagame(
            lock,
            "Modern",
            readModernMetagameDecks(ROOT),
            MODERN_METAGAME_DECKS_PATH
        );
        reportOwnerMetagame(
            lock,
            "Pioneer",
            readPioneerMetagameDecks(ROOT),
            PIONEER_METAGAME_DECKS_PATH
        );
        reportOwnerMetagame(
            lock,
            "Standard",
            readStandardMetagameDecks(ROOT),
            STANDARD_METAGAME_DECKS_PATH
        );
        reportOwnerMetagame(
            lock,
            "Legacy",
            readLegacyMetagameDecks(ROOT),
            LEGACY_METAGAME_DECKS_PATH
        );
        reportOwnerMetagame(
            lock,
            "Vintage",
            readVintageMetagameDecks(ROOT),
            VINTAGE_METAGAME_DECKS_PATH
        );
        reportOwnerMetagame(
            lock,
            "Pauper",
            readPauperMetagameDecks(ROOT),
            PAUPER_METAGAME_DECKS_PATH
        );
        return;
    }
    const targetsAt = process.argv.indexOf("--targets");
    if (targetsAt !== -1 && process.argv.includes("--families")) {
        // `--targets` is the COVERAGE report; a family ranking for one Target
        // is `--families --target <id>`. Never drop a flag silently.
        process.stderr.write(
            "oracle:report — --families ranks a Ranking Target (--set, --pool, --target), not --targets\n"
        );
        process.exit(1);
    }
    if (targetsAt !== -1) {
        const only = process.argv[targetsAt + 1];
        await reportTargets(
            lock,
            only === undefined || only.startsWith("--") ? undefined : only
        );
        return;
    }
    if (process.argv.includes("--frames")) {
        reportFrames(lock);
        return;
    }
    const deltaAt = process.argv.indexOf("--delta");
    if (deltaAt !== -1) {
        const ref = process.argv[deltaAt + 1];
        reportDelta(
            lock,
            ref === undefined || ref.startsWith("--") ? ORIGIN_BASE : ref
        );
        return;
    }
    const gapQuery = flag("--gap");
    if (gapQuery !== undefined) {
        reportGapCards(lock, gapQuery, readTarget(lock));
        return;
    }
    const byFamily = process.argv.includes("--families");
    const rank = (target: Target | null): void => {
        const ids = target?.ids ?? null;
        const label = target?.label ?? null;
        if (byFamily)
            reportFamilies(
                rankClauseFamilies(lock, ids),
                rowCount("--families"),
                label
            );
        else reportGaps(rankGrammarGaps(lock, ids), rowCount("--gaps"), label);
    };

    const { corpus, grammarVersion } = lock.header;
    const counts = deriveCounts(lock.cards);
    const formats = deriveFormats(lock.cards, poolOracleIds());
    process.stdout.write(
        `\nOracle compiler — grammar ${grammarVersion}\n` +
            `corpus ${corpus.downloadUri.split("/").pop()} (Scryfall updated_at ${corpus.updatedAt})\n`
    );

    const target = readTarget(lock);
    if (target !== null) {
        reportTargetState(lock, target);
        rank(target);
        return;
    }
    process.stdout.write("\n");

    process.stdout.write(
        `${"format".padEnd(12)}${"total".padStart(8)}${"ready".padStart(9)}${"quar".padStart(9)}` +
            `${"unparsed".padStart(11)}${"pool".padStart(9)}\n`
    );
    process.stdout.write(`${"-".repeat(58)}\n`);
    for (const format of REPORTED_FORMATS) {
        const row = formats[format];
        process.stdout.write(
            `${format.padEnd(12)}${String(row.total).padStart(8)}` +
                `${String(row.ready).padStart(9)}${String(row.quarantine).padStart(9)}` +
                `${String(row.unparsed).padStart(11)}${String(row.pool).padStart(9)}\n` +
                `${"".padEnd(12)}${"".padStart(8)}${pct(row.ready, row.total).padStart(9)}` +
                `${pct(row.quarantine, row.total).padStart(9)}${pct(row.unparsed, row.total).padStart(11)}` +
                `${pct(row.pool, row.total).padStart(9)}\n`
        );
    }
    process.stdout.write(
        `\ncorpus     ${counts.total} cards: ${counts.ready} ready, ` +
            `${counts.quarantine} quarantine, ${counts.unparsed} unparsed\n`
    );
    process.stdout.write(
        `\n"pool" is the cards already covered by a HAND-WRITTEN definition today.\n` +
            `It is the baseline the compiler is measured against, not part of its output.\n`
    );
    // The protocol cards' exit route (issue #3868): a report line, never a
    // red — equality with a closure is unproven, so a person compares.
    const closure = [...closureOracleIds(corpusNameIndex(lock))]
        .map((id) => lock.cards.find((c) => c.oracleId === id)!.name)
        .sort();
    process.stdout.write(
        `\nclosure cards whose Oracle text now compiles — compare behaviour by hand ` +
            `(${closure.length}): ${closure.length === 0 ? "none" : closure.join(", ")}\n`
    );

    rank(null);
}

if (import.meta.main) {
    await main();
}
