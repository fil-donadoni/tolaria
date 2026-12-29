/**
 * The Bot-play verdicts of the hand-written cards (issue #15240) — the
 * artifact's shape and the pure rules around it.
 *
 * The lockfile's sweep plays the COMPILED definition only, and `bot:reach`
 * plays the cards of its Target Lists; a hand-written card outside them was
 * never played in the definition that ships. `bun run bot:reach:hand` records
 * one row per hand-written card in {@link HAND_WRITTEN_REACH_PATH}: a Target
 * List's verdict when it was measured on today's definition, else its own.
 *
 * Two hashes, because two readers need them. `defHash` folds in function
 * bodies, whose text depends on the runtime's transpiler (Bun and Vitest
 * disagree on half the cards), so only the Bun command compares it with a
 * live definition. `dataHash` covers the plain data alone and reads the same
 * everywhere: `catalogue:pack` uses it to refuse a verdict on an older
 * definition. An edit to a function body only is caught by the next
 * `bot:reach:hand`, not by the pack.
 *
 * A file of its own, never rows added to `data/bot-reach-findings.json`: that
 * artifact's scope is its Target Lists, and both `gaps:sync` (which files
 * issues from it) and the Bot Findings page read it as exactly that.
 *
 * Immune to merge conflicts by shape: one row per line, sorted by oracle id,
 * no header and no tally. Each row carries its own provenance (`defHash`,
 * `botHash`), so a PR that adds a hand-written card adds one line.
 */
import { createHash } from "node:crypto";
import type { BotReachCause } from "../../convex/gre/ai/botReach";
import type { BotReachOutcome } from "../../convex/gre/ai/botReach";

export const HAND_WRITTEN_REACH_PATH = "data/hand-written-bot-reach.json";

export interface HandWrittenReachRow {
    readonly oracleId: string;
    readonly name: string;
    readonly outcome: BotReachOutcome;
    readonly cause?: BotReachCause;
    /** The Bot Gap key — absent iff the card was `played`. */
    readonly gap?: string;
    /** The definition that was played, function bodies included. */
    readonly defHash: string;
    /** The same definition's plain data ({@link definitionDataHash}). */
    readonly dataHash: string;
    /** The Bot that played it. */
    readonly botHash: string;
}

/** A card in scope, with the hash of the definition that ships today. */
export interface HandWrittenCardKey {
    readonly oracleId: string;
    readonly defHash: string;
    readonly dataHash: string;
}

/** A Target List's verdict on a hand-written definition
 *  (`data/bot-reach-findings.json`), as far as this module reads it. */
export interface TargetVerdict {
    readonly oracleId: string;
    readonly outcome: string;
    readonly cause?: string;
    readonly defHash?: string;
}

/** Hash of a definition's plain data: a function counts as present, its body
 *  does not. The same under every runtime. */
export function definitionDataHash(definition: unknown): string {
    const text =
        JSON.stringify(definition, (_key, value: unknown) =>
            typeof value === "function" ? "function" : value
        ) ?? "";
    return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * The verdicts that hold for the definitions shipping today. A row played on
 * an older definition proves nothing and is left out, so its card counts as
 * not tried. A Target List's verdict on the row's own definition wins: that
 * sweep is refreshed on its own schedule.
 */
export function currentVerdicts(
    rows: readonly HandWrittenReachRow[],
    targets: readonly TargetVerdict[],
    dataHashes: ReadonlyMap<string, string>
): Map<string, HandWrittenReachRow | TargetVerdict> {
    const byId = new Map(targets.map((t) => [t.oracleId, t]));
    return new Map(
        rows
            .filter((row) => dataHashes.get(row.oracleId) === row.dataHash)
            .map((row) => {
                const target = byId.get(row.oracleId);
                const holds =
                    target?.defHash === row.defHash &&
                    target.cause !== "harness-error";
                return [row.oracleId, holds ? target : row];
            })
    );
}

/**
 * What a run keeps and what it plays. A row survives while its definition is
 * unchanged, unless the sweep itself failed on it (`harness-error`); a Bot that moved does not discard it (the lockfile's own rule,
 * issue #6463) — `replay` is the one whole re-measurement. A row whose card
 * left the scope is dropped.
 */
export function planHandWrittenReach(
    scope: readonly HandWrittenCardKey[],
    previous: readonly HandWrittenReachRow[],
    replay = false
): { readonly kept: HandWrittenReachRow[]; readonly toPlay: string[] } {
    const rows = new Map(previous.map((r) => [r.oracleId, r]));
    const kept: HandWrittenReachRow[] = [];
    const toPlay: string[] = [];
    for (const card of scope) {
        const row = replay ? undefined : rows.get(card.oracleId);
        if (
            row !== undefined &&
            row.defHash === card.defHash &&
            row.cause !== "harness-error"
        )
            kept.push({ ...row, dataHash: card.dataHash });
        else toPlay.push(card.oracleId);
    }
    return { kept, toPlay };
}

/** Deal the work round-robin, so no shard gets one Set's slow cards. */
export function dealShards<T>(items: readonly T[], count: number): T[][] {
    const shards: T[][] = Array.from({ length: Math.max(1, count) }, () => []);
    items.forEach((item, i) => shards[i % shards.length]!.push(item));
    return shards.filter((s) => s.length > 0);
}

/** Processes a run may start: the cores the machine has free, two to five —
 *  a load average lags a burst that is already over, hence the floor. */
export function shardCount(cores: number, load1: number): number {
    return Math.min(5, Math.max(2, Math.floor(cores - load1)));
}

export function serializeHandWrittenReach(
    rows: readonly HandWrittenReachRow[]
): string {
    const sorted = [...rows].sort((a, b) =>
        a.oracleId < b.oracleId ? -1 : a.oracleId > b.oracleId ? 1 : 0
    );
    if (sorted.length === 0) return "[]\n";
    return `[\n${sorted.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n]\n`;
}

export function parseHandWrittenReach(text: string): HandWrittenReachRow[] {
    return JSON.parse(text) as HandWrittenReachRow[];
}
