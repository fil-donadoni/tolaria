/**
 * The `ready` delta between two Oracle lockfiles, per set and across the
 * corpus — what `bun run oracle:report --delta [<ref>]` prints, and the number
 * a compiler change owes its PR (PRD issue #3820: "every rule lands with its
 * measured effect").
 *
 * Pure over in-memory rows so the arithmetic has a unit test; the script owns
 * reading the baseline out of git and the sets out of `data/json/`.
 */

import type { CardRow } from "./oracle-lockfile";
import { classifyVerdict } from "./oracle-bot-reach";

/** One set's membership, by Scryfall oracle id (MTGJSON `scryfallOracleId`). */
export interface SetMembership {
    readonly code: string;
    readonly oracleIds: ReadonlySet<string>;
}

export interface ReadyDeltaRow {
    /** A set code, or `"corpus"`. */
    readonly scope: string;
    readonly before: number;
    readonly after: number;
    /** Names that reached `ready`, sorted. */
    readonly gained: readonly string[];
    /** Names that were `ready` and are no longer, sorted. */
    readonly lost: readonly string[];
}

function readyIds(rows: readonly CardRow[]): Map<string, string> {
    const ready = new Map<string, string>();
    for (const row of rows)
        if (row.state === "ready") ready.set(row.oracleId, row.name);
    return ready;
}

function row(
    scope: string,
    before: ReadonlyMap<string, string>,
    after: ReadonlyMap<string, string>,
    within: (oracleId: string) => boolean
): ReadyDeltaRow {
    const gained: string[] = [];
    const lost: string[] = [];
    let beforeCount = 0;
    let afterCount = 0;
    for (const [id, name] of before) {
        if (!within(id)) continue;
        beforeCount++;
        if (!after.has(id)) lost.push(name);
    }
    for (const [id, name] of after) {
        if (!within(id)) continue;
        afterCount++;
        if (!before.has(id)) gained.push(name);
    }
    return {
        scope,
        before: beforeCount,
        after: afterCount,
        gained: gained.sort(),
        lost: lost.sort(),
    };
}

/** One row per set (in the order given), then the corpus row. */
export function readyDelta(
    before: readonly CardRow[],
    after: readonly CardRow[],
    sets: readonly SetMembership[]
): ReadyDeltaRow[] {
    const b = readyIds(before);
    const a = readyIds(after);
    return [
        ...sets.map((set) =>
            row(set.code, b, a, (id) => set.oracleIds.has(id))
        ),
        row("corpus", b, a, () => true),
    ];
}

function signed(n: number): string {
    return n > 0 ? `+${n}` : String(n);
}

/** The table `oracle:report --delta` prints. */
export function formatReadyDelta(
    rows: readonly ReadyDeltaRow[],
    baseline: string
): string {
    const lines = [
        `ready delta against ${baseline}`,
        `${"scope".padEnd(10)}${"before".padStart(8)}${"after".padStart(8)}${"delta".padStart(8)}${"lost".padStart(6)}`,
        "-".repeat(40),
    ];
    for (const r of rows) {
        lines.push(
            `${r.scope.padEnd(10)}${String(r.before).padStart(8)}${String(r.after).padStart(8)}` +
                `${signed(r.after - r.before).padStart(8)}${String(r.lost.length).padStart(6)}`
        );
    }
    return `${lines.join("\n")}\n`;
}

/**
 * The Bot-verdict side of the delta (ADR 0158 § 2a, issue #6688), read with
 * the sweep's own classification (`classifyVerdict`) so the two can never
 * disagree: a session PLAYS its graduations — a frozen one leaves `ready`
 * for `quarantine` and is named here, never silently absent from `gained` —
 * and CARRIES drift verdicts, marked `botStale`, which the base replays
 * after the merge.
 */
export interface VerdictDelta {
    /** Rows this tree graduated against the baseline that carry a verdict. */
    readonly graduated: number;
    /** The graduations the Bot froze (`bot-unreachable`), sorted. */
    readonly frozen: readonly string[];
    /** Rows carrying a verdict played on another definition (`botStale`) —
     *  this branch's carries and any the base has not replayed yet. */
    readonly carried: number;
}

export function verdictDelta(
    before: readonly CardRow[],
    after: readonly CardRow[]
): VerdictDelta {
    const baseline = new Map(before.map((r) => [r.oracleId, r] as const));
    let graduated = 0;
    let carried = 0;
    const frozen: string[] = [];
    for (const r of after) {
        if (r.botReach === undefined || r.definition === undefined) continue;
        if (r.botStale === true) {
            carried++;
            continue;
        }
        const known = classifyVerdict(baseline.get(r.oracleId), r.definition);
        if (known.kind !== "graduation") continue;
        graduated++;
        if (r.botReach === "frozen") frozen.push(r.name);
    }
    return { graduated, frozen: frozen.sort(), carried };
}

/** The lines `oracle:report --delta` prints under the table. */
export function formatVerdictDelta(delta: VerdictDelta): string {
    const frozen =
        delta.frozen.length > 0
            ? `, ${delta.frozen.length} frozen by the Bot: ${delta.frozen.join(", ")}`
            : "";
    return (
        `bot verdicts: ${delta.graduated} graduation(s) played here${frozen}\n` +
        `bot verdicts: ${delta.carried} row(s) carry a stale verdict (drift) — the base replays them after the merge\n`
    );
}

/** A card `ready` on both sides whose compiled definition differs. */
export interface DefinitionMove {
    readonly name: string;
    /** Top-level definition keys that changed, sorted. */
    readonly keys: readonly string[];
}

/** Every card `ready` before AND after whose definition moved (issue
 *  #14892): a rule that changes what a card means without changing its state
 *  is invisible to the `gained`/`lost` columns. */
export function definitionMoved(
    before: readonly CardRow[],
    after: readonly CardRow[]
): DefinitionMove[] {
    const old = new Map<string, CardRow>();
    for (const r of before) if (r.state === "ready") old.set(r.oracleId, r);
    const moved: DefinitionMove[] = [];
    for (const r of after) {
        const prior = old.get(r.oracleId);
        if (r.state !== "ready" || prior === undefined) continue;
        const a = (prior.definition ?? {}) as Record<string, unknown>;
        const b = (r.definition ?? {}) as Record<string, unknown>;
        const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])]
            .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
            .sort();
        if (keys.length > 0) moved.push({ name: r.name, keys });
    }
    return moved.sort((x, y) =>
        x.name < y.name ? -1 : x.name > y.name ? 1 : 0
    );
}

/** The `definition moved` block; printed also when it is 0. */
export function formatDefinitionMoved(
    moved: readonly DefinitionMove[]
): string {
    const lines = [
        `definition moved: ${moved.length} card(s) ready on both sides`,
    ];
    for (const m of moved) lines.push(`  ${m.name}: ${m.keys.join(", ")}`);
    return `${lines.join("\n")}\n`;
}

function fnv(seed: string): number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** A reproducible draw of `n` names, seeded by the merge base's sha: the
 *  author does not pick the cards. Fewer than `n` returns all, sorted. */
export function sampleNewlyReady(
    names: readonly string[],
    n: number,
    seed: string
): string[] {
    const pool = [...names].sort();
    if (pool.length <= n) return pool;
    let state = fnv(seed) || 1;
    const next = (): number => {
        // mulberry32
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    return pool.slice(0, n).sort();
}

export interface SampledCard {
    readonly name: string;
    readonly text: string;
    readonly definition: unknown;
}

/** Oracle text and compiled definition, side by side, for the reviewer. */
export function formatReadySample(cards: readonly SampledCard[]): string {
    const out = [`read sample: ${cards.length} newly ready card(s)`];
    for (const c of cards)
        out.push(
            "",
            `## ${c.name}`,
            c.text,
            "```json",
            JSON.stringify(c.definition, null, 2) ?? "null",
            "```"
        );
    return `${out.join("\n")}\n`;
}
