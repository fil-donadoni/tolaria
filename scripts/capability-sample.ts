#!/usr/bin/env bun
// `bun run capability:sample` — draw a Capability Sample, or read a judged
// one (ADR 0192, Decision 6; `scripts/lib/capability-sample.ts` says how).
//
//   draw  — from the generated file (`--from`, else derived in memory from
//           the catalogue, the same content `capabilities:derive` writes),
//           the Card Capabilities layer (`--profiles`, else the checked-in
//           seed) and a model's nominations (`--nominations`, a JSON array
//           of card ids); writes `data/capability-samples/<rule>.json`
//           unless `--out` says otherwise. The editor's sample queue lists
//           every file in that directory.
//   read  — the sample against the layer's reviewed rows (`--profiles`, an
//           editor export or the checked-in seed): pass, miss or incomplete
//           per half, against the thresholds ADR 0192 fixed.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { catalogueDefinitions, tryGetDefinition } from "../convex/cards";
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

const SEED_LAYER = "data/card-profiles/capabilities.json";

function readJson<T>(path: string): T {
    return JSON.parse(readFileSync(resolve(path), "utf-8")) as T;
}

function main(): void {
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
    });
    const out = resolve(
        args.out ?? defaultSamplePath(args.capability, args.relation)
    );
    // The samples directory is empty until the first draw, and git keeps no
    // empty directory.
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, serializeCapabilitySample(sample));
    console.log(
        `capability:sample ${args.capability}.${args.relation} — seed ${args.seed}, fires on ${sample.fires}: ${sample.precision.length} precision, ${sample.recall.length} recall\n  → ${out}`
    );
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `capability:sample: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
