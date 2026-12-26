#!/usr/bin/env bun
/**
 * The draft pick exam (issue #14752): for real packs seen by top players, with
 * the Pool they had, does the Bot Drafter take the card they took? Printed with
 * the set's checked-in Pick Ratings and without, against the rule in
 * `scripts/lib/draft-pick-exam.ts`. Run by hand; never a gate.
 *
 * Dataset: the "draft data" file of the set's Premier Draft, from
 * https://www.17lands.com/public_datasets (CC BY 4.0), downloaded by hand and
 * not committed.
 *
 * Usage:
 *   bun scripts/draft-pick-exam.ts <SETCODE> <draft_data_public.<SET>.PremierDraft.csv.gz> [--every <n>]
 *
 *   --every   keep one top player's draft in n (default 50); the same drafts
 *             on every run
 *
 * Not asked: a pack of one card, and a pack holding a card we do not have. The
 * Bot plays each pick with the player's Pool, not its own, and without the
 * reading of what its neighbours pass (`draftSignal`).
 *
 * Exit: 0 read (pass or not), 2 usage.
 */
import { listScopeCards } from "../convex/limited/cardRatingsCore";
import { chooseBotPick } from "../convex/limited/botDrafter";
import type { DraftPackCard } from "../convex/limited/eventTypes";
import { getPickRating } from "../convex/limited/pickRatings";
import { draftLabGetCardEvalMeta } from "../src/lib/limited/draftLabCardMeta";
import {
    buildDraftLabCardProfile,
    standardPackSlots,
} from "../src/lib/limited/draftLabEngine";
import {
    EXAM_MIN_GAIN,
    examPasses,
    inSample,
    readExam,
    type ExamPick,
    type ExamReading,
} from "./lib/draft-pick-exam";
import { readTopPlayerRows } from "./lib/seventeen-lands-reader";
import { makeRng } from "../convex/gre/rng";

const args = process.argv.slice(2);
const everyAt = args.indexOf("--every");
const every = everyAt === -1 ? 50 : Number(args[everyAt + 1]);
const [setArg, datasetPath] = args;
if (!setArg || !datasetPath || !Number.isInteger(every) || every < 1) {
    console.error(
        "usage: bun scripts/draft-pick-exam.ts <SETCODE> <draft dataset .csv.gz> [--every <n>]"
    );
    process.exit(2);
}
const scope = setArg.toLowerCase();
const cardIds = new Map(listScopeCards(scope).map((c) => [c.name, c.cardId]));
if (cardIds.size === 0) {
    console.error(`${scope}: no checked-in Booster Config`);
    process.exit(2);
}

/** The cards of a row under `prefix`, one entry per copy. A card we do not
 *  have keeps its name as id: the Bot counts it and cannot read it. */
function cardsOf(
    columns: readonly { name: string; at: number }[],
    row: readonly string[]
): DraftPackCard[] {
    return columns.flatMap(({ name, at }) =>
        Array.from({ length: Number(row[at]) }, (_, copy) => ({
            pickId: `${name}#${copy}`,
            scryfallId: cardIds.get(name) ?? name,
            cardId: cardIds.get(name) ?? name,
            cardName: name,
        }))
    );
}

function columnsUnder(header: readonly string[], prefix: string) {
    return header.flatMap((column, at) =>
        column.startsWith(prefix)
            ? [{ name: column.slice(prefix.length), at }]
            : []
    );
}

const getCardProfile = buildDraftLabCardProfile(standardPackSlots(scope));
const picks: ExamPick[] = [];
let unknownPacks = 0;
let layout: {
    pack: ReturnType<typeof columnsUnder>;
    pool: ReturnType<typeof columnsUnder>;
    draftId: number;
    pickNumber: number;
    taken: number;
} | null = null;

for await (const { header, row } of readTopPlayerRows(datasetPath, (line) =>
    inSample(line.split(",", 3)[2], every)
)) {
    layout ??= {
        pack: columnsUnder(header, "pack_card_"),
        pool: columnsUnder(header, "pool_"),
        draftId: header.indexOf("draft_id"),
        pickNumber: header.indexOf("pick_number"),
        taken: header.indexOf("pick"),
    };
    const pack = cardsOf(layout.pack, row);
    if (pack.length < 2) continue;
    if (pack.some((c) => !cardIds.has(c.cardName))) {
        unknownPacks++;
        continue;
    }
    const pool = cardsOf(layout.pool, row);
    const taken = row[layout.taken];
    const agrees = (rated: boolean) => {
        const pickId = chooseBotPick(pack, pool, draftLabGetCardEvalMeta, {
            packsSeen: [],
            getCardProfile,
            getPickRating: rated
                ? (cardId) => getPickRating(scope, cardId)
                : undefined,
        });
        return pack.find((c) => c.pickId === pickId)!.cardName === taken;
    };
    picks.push({
        draftId: row[layout.draftId],
        pick: Number(row[layout.pickNumber]) + 1,
        packSize: pack.length,
        withRatings: agrees(true),
        withoutRatings: agrees(false),
    });
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
function line(label: string, r: ExamReading): string {
    return (
        `${label.padEnd(12)} picks ${String(r.picks).padStart(6)} · chance ${pct(r.chance)} · ` +
        `without ratings ${pct(r.withoutRatings)} · with ratings ${pct(r.withRatings)} · ` +
        `gain ${pct(r.gain)} [${pct(r.gainLow)}, ${pct(r.gainHigh)}]`
    );
}
const read = (subset: readonly ExamPick[]) => readExam(subset, makeRng(1));
const all = read(picks);
console.log(
    `draft pick exam · ${scope} · ${all.drafts} drafts · ${unknownPacks} packs skipped (a card we do not have)`
);
console.log(line("all picks", all));
for (const [label, from, to] of [
    ["picks 1-3", 1, 3],
    ["picks 4-8", 4, 8],
    ["picks 9+", 9, 99],
] as const) {
    const subset = picks.filter((p) => p.pick >= from && p.pick <= to);
    if (subset.length > 0) console.log(line(label, read(subset)));
}
console.log(
    `rule: gain ≥ ${pct(EXAM_MIN_GAIN)} and interval above zero — ${examPasses(all) ? "PASS" : "FAIL"}`
);
