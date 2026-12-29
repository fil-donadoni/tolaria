#!/usr/bin/env bun
/**
 * `bun run bot:reach:hand [--replay]` — play every hand-written card outside
 * `bot:reach`'s Target Lists with the Bot, in the definition that ships, and
 * record the verdicts in `data/hand-written-bot-reach.json` (issue #15240).
 *
 * Incremental: only cards with no row, or whose definition changed, are
 * played — after adding one hand-written card it takes seconds. `--replay`
 * plays them all (about a second a card, split over the free cores).
 *
 * The verdicts do not depend on the split or on the machine's load: the
 * search runs a fixed iteration budget, never wall-clock.
 */
import { spawn } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import type { CardDefinition } from "../convex/cards/types";
import type { BotReachVerdict } from "../convex/gre/ai/botReach";
import type { CompiledDefinition } from "../convex/oracle/types";
import {
    dealShards,
    HAND_WRITTEN_REACH_PATH,
    parseHandWrittenReach,
    planHandWrittenReach,
    serializeHandWrittenReach,
    shardCount,
    type HandWrittenReachRow,
} from "./lib/hand-written-reach";
import {
    handWrittenPrintIds,
    type CardIndexEntry,
} from "./lib/hand-written-catalogue";
import {
    botGapKey,
    botHash,
    definitionHash,
    FINDINGS_PATH,
    parseFindings,
} from "./lib/oracle-bot-reach";
import { POOL_PROJECTION_SOURCE } from "./lib/oracle-lockfile";
import { handWrittenDefinition } from "./target-bot-reach";

const ROOT = join(import.meta.dirname, "..");

interface ScopedCard {
    readonly oracleId: string;
    readonly name: string;
    readonly definition: CardDefinition;
    readonly defHash: string;
}

/** The hand-written cards `bot:reach` does not measure as hand-written. */
async function scopedCards(): Promise<ScopedCard[]> {
    const registry = await import("../convex/cards/registry");
    const { getAllRawCards } = await import("../convex/cards/catalogue");
    const walked = new Map(getAllRawCards().map((raw) => [raw.id, raw]));
    const index = JSON.parse(
        readFileSync(join(ROOT, POOL_PROJECTION_SOURCE), "utf8")
    ) as CardIndexEntry[];
    const measured = new Set(
        parseFindings(readFileSync(join(ROOT, FINDINGS_PATH), "utf8"))
            .findings.filter((f) => f.source === "hand-written")
            .map((f) => f.oracleId)
    );
    return [...handWrittenPrintIds(index, walked.keys())]
        .filter(([oracleId]) => !measured.has(oracleId))
        .map(([oracleId, printId]) => {
            const definition = handWrittenDefinition(printId, walked, registry);
            return {
                oracleId,
                name: definition.name,
                definition,
                defHash: definitionHash(definition),
            };
        });
}

/** One shard: play the named cards, write their rows. */
async function runShard(idsPath: string, outPath: string): Promise<void> {
    const { playBotReach } = await import("../convex/gre/ai/botReach");
    const { castShape } = await import("../convex/gre/ai/botReachForm");
    const { collectOps } = await import("../convex/oracle/gates");
    const ids = new Set(JSON.parse(readFileSync(idsPath, "utf8")) as string[]);
    const hash = botHash(ROOT);
    const rows: HandWrittenReachRow[] = [];
    for (const card of await scopedCards()) {
        if (!ids.has(card.oracleId)) continue;
        let verdict: BotReachVerdict;
        try {
            verdict = playBotReach(card.definition);
        } catch (error) {
            // The sweep failing, never the card (`target-bot-reach.ts`).
            verdict = {
                outcome: "ignored",
                cause: "harness-error",
                form: String(error).slice(0, 120),
            };
        }
        const gap = botGapKey(
            verdict,
            collectOps(card.definition as unknown as CompiledDefinition),
            castShape(card.definition)
        );
        rows.push({
            oracleId: card.oracleId,
            name: card.name,
            outcome: verdict.outcome,
            ...(verdict.cause === undefined ? {} : { cause: verdict.cause }),
            ...(gap === undefined ? {} : { gap }),
            defHash: card.defHash,
            botHash: hash,
        });
    }
    writeFileSync(outPath, serializeHandWrittenReach(rows));
}

/** Play `ids` over child processes; throws when one fails. */
async function playSharded(ids: string[]): Promise<HandWrittenReachRow[]> {
    const dir = mkdtempSync(join(tmpdir(), "hand-written-reach-"));
    try {
        const shards = dealShards(
            ids,
            shardCount(cpus().length, loadavg()[0]!)
        );
        console.log(`${ids.length} card(s) over ${shards.length} process(es)`);
        const results = await Promise.all(
            shards.map(
                (shard, i) =>
                    new Promise<HandWrittenReachRow[]>((ok, fail) => {
                        const input = join(dir, `${i}.ids.json`);
                        const output = join(dir, `${i}.rows.json`);
                        writeFileSync(input, JSON.stringify(shard));
                        spawn(
                            "bun",
                            [import.meta.filename, "--shard", input, output],
                            { cwd: ROOT, stdio: "inherit" }
                        ).on("close", (code) =>
                            code === 0
                                ? ok(
                                      parseHandWrittenReach(
                                          readFileSync(output, "utf8")
                                      )
                                  )
                                : fail(new Error(`shard ${i} exited ${code}`))
                        );
                    })
            )
        );
        return results.flat();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

async function main(): Promise<void> {
    const shard = process.argv.indexOf("--shard");
    if (shard !== -1)
        return runShard(process.argv[shard + 1]!, process.argv[shard + 2]!);

    const path = join(ROOT, HAND_WRITTEN_REACH_PATH);
    const previous = existsSync(path)
        ? parseHandWrittenReach(readFileSync(path, "utf8"))
        : [];
    const { kept, toPlay } = planHandWrittenReach(
        await scopedCards(),
        previous,
        process.argv.includes("--replay")
    );
    const played = toPlay.length === 0 ? [] : await playSharded(toPlay);
    if (played.length !== toPlay.length)
        throw new Error(
            `${toPlay.length} card(s) to play, ${played.length} verdict(s)`
        );
    const rows = [...kept, ...played];
    writeFileSync(path, serializeHandWrittenReach(rows));
    const used = rows.filter((r) => r.outcome === "played").length;
    console.log(
        `${HAND_WRITTEN_REACH_PATH}: ${rows.length} card(s), ${used} the Bot plays, ` +
            `${rows.length - used} it does not; ${played.length} played now, ${kept.length} kept`
    );
}

if (import.meta.main) await main();
