#!/usr/bin/env bun
// `bun run capability:sample` — draw a Capability Sample, or read a judged
// one (ADR 0192, Decision 6; `scripts/lib/capability-sample.ts` says how).
//
//   draw  — from the generated file (`--from`, else derived in memory from
//           the catalogue, the same content `capabilities:derive` writes),
//           the Card Capabilities layer (`--profiles`, else the checked-in
//           seed) and a model's nominations (`--nominations`, a JSON array
//           of card ids), plus, for a sample with a Tagger row, the cards
//           the Scryfall Tagger project tags with the goal (`--tagger`:
//           `auto` fetches the day's bulk file into ~/.cache/tolaria/tagger,
//           `off` skips it, a path reads a local oracle-tags JSONL file);
//           writes `data/capability-samples/<rule>.json`
//           unless `--out` says otherwise. The editor's sample queue lists
//           every file in that directory.
//   read  — the sample against the layer's reviewed rows (`--profiles`, an
//           editor export or the checked-in seed): pass, miss or incomplete
//           per half, against the thresholds ADR 0192 fixed.
import {
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { catalogueDefinitions, tryGetDefinition } from "../convex/cards";
import type { CapabilitySampleRelation } from "../convex/cards/capabilityRegistry";
import type { CapabilitySampleFile } from "../convex/gre/ai/capabilities/sample";
import {
    deriveCapabilitiesFile,
    type CapabilitiesFile,
} from "./lib/capabilities-derive";
import {
    defaultSamplePath,
    drawCapabilitySample,
    formatSampleOutcome,
    layerRowsOf,
    parseCapabilitySampleArgs,
    readCapabilitySample,
    serializeCapabilitySample,
} from "./lib/capability-sample";
import {
    loadOracleTags,
    oracleToCardIds,
    parseOracleTags,
    SCRYFALL_HEADERS,
    taggerNominees,
    taggerRowOf,
    type OracleTagsSource,
} from "./lib/tagger-nominations";

const SEED_LAYER = "data/card-profiles/capabilities.json";

function readJson<T>(path: string): T {
    return JSON.parse(readFileSync(resolve(path), "utf-8")) as T;
}

const CARD_INDEX = "data/card-index.json";
const TAGGER_CACHE = join(homedir(), ".cache", "tolaria", "tagger");

async function fetchOk(url: string): Promise<Response> {
    const response = await fetch(url, { headers: SCRYFALL_HEADERS });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response;
}

/** The oracle tags `--tagger` names: the day's Scryfall file (`auto`, cached)
 * , or a local JSONL file, recorded by its path. */
async function oracleTagsOf(tagger: string): Promise<OracleTagsSource> {
    if (tagger !== "auto") {
        const jsonl = readFileSync(resolve(tagger), "utf-8");
        return { updatedAt: `file:${basename(tagger)}`, jsonl };
    }
    return loadOracleTags({
        cacheDir: TAGGER_CACHE,
        getJson: async (url) => (await fetchOk(url)).json(),
        getBytes: async (url) =>
            new Uint8Array(await (await fetchOk(url)).arrayBuffer()),
        readCache: (path) =>
            existsSync(path) ? readFileSync(path, "utf-8") : null,
        // Written beside and renamed: an interrupted write leaves no
        // truncated file for the rest of the day.
        writeCache: (path, text) => {
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(`${path}.part`, text);
            renameSync(`${path}.part`, path);
        },
    });
}

/** The Tagger nominees of a sample, or none when `--tagger off` or the
 *  sample has no Tagger row. */
async function taggerInput(
    capability: string,
    relation: CapabilitySampleRelation,
    tagger: string
): Promise<{ taggerNominations?: string[]; taggerUpdatedAt?: string }> {
    const row = taggerRowOf(capability, relation);
    if (row === null && tagger !== "off" && tagger !== "auto") {
        console.warn(
            `capability:sample: ${capability}.${relation} has no Tagger row — ${tagger} is not read`
        );
    }
    if (tagger === "off" || row === null) return {};
    const source = await oracleTagsOf(tagger);
    const cardsOf = oracleToCardIds(
        readJson<{ scryfallId: string; oracleId: string }[]>(CARD_INDEX)
    );
    const taggerNominations = taggerNominees(
        parseOracleTags(source.jsonl),
        row,
        cardsOf,
        (ref) =>
            console.warn(
                `capability:sample: Tagger tag ${ref.slug} (${ref.id}) is no longer in the file — it nominates nothing`
            )
    );
    return { taggerNominations, taggerUpdatedAt: source.updatedAt };
}

async function main(): Promise<void> {
    const args = parseCapabilitySampleArgs(process.argv.slice(2));
    const layer = layerRowsOf(readJson(args.profiles ?? SEED_LAYER));
    if (args.command === "read") {
        const sample = readJson<CapabilitySampleFile>(args.sample);
        console.log(formatSampleOutcome(readCapabilitySample(sample, layer)));
        return;
    }
    const file: CapabilitiesFile = args.from
        ? readJson(args.from)
        : deriveCapabilitiesFile(catalogueDefinitions());
    const sample = drawCapabilitySample({
        file,
        capability: args.capability,
        relation: args.relation,
        seed: args.seed,
        layer,
        modelNominations: args.nominations
            ? readJson<string[]>(args.nominations)
            : [],
        nameOf: (cardId) => tryGetDefinition(cardId)?.name ?? null,
        ...(await taggerInput(args.capability, args.relation, args.tagger)),
    });
    const out = resolve(
        args.out ?? defaultSamplePath(args.capability, args.relation)
    );
    // The samples directory is empty until the first draw, and git keeps no
    // empty directory.
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, serializeCapabilitySample(sample));
    console.log(
        `capability:sample ${args.capability}.${args.relation} — seed ${args.seed}, fires on ${sample.fires}: ${sample.precision.length} precision, ${sample.recall.length} recall${sample.taggerUpdatedAt === undefined ? "" : ` (Tagger ${sample.taggerUpdatedAt})`}\n  → ${out}`
    );
}

main().catch((error: unknown) => {
    console.error(
        `capability:sample: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
