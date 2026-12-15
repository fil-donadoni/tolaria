#!/usr/bin/env bun
// `bun run capabilities:derive` — the generated file of derived Capabilities
// (ADR 0192, Decision 2): every playable card's Capabilities, and per rule
// how many cards it fires on and the shapes it could not read
// (`scripts/lib/capabilities-derive.ts` says how the file is laid out).
//
// Written to `--out`, else to the system temp directory.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { catalogueDefinitions } from "../convex/cards";
import {
    deriveCapabilitiesFile,
    parseCapabilitiesDeriveArgs,
    serializeCapabilitiesFile,
} from "./lib/capabilities-derive";

function main(): void {
    const args = parseCapabilitiesDeriveArgs(process.argv.slice(2));
    const out = resolve(
        args.out ?? join(tmpdir(), "derived-capabilities.json")
    );
    const file = deriveCapabilitiesFile(catalogueDefinitions());
    writeFileSync(out, serializeCapabilitiesFile(file));
    console.log(
        [
            `capabilities:derive — ${file.cardsRead} cards read, ${file.cards.length} tagged, ${file.unread.length} unread shapes, ${file.opaque.length} opaque bodies, ${file.layer.length} disagreements with the layer`,
            ...file.rules.map(
                (r) => `  ${r.rule}: fires on ${r.fires}, unread ${r.unread}`
            ),
            `  → ${out}`,
        ].join("\n")
    );
}

try {
    main();
} catch (error: unknown) {
    console.error(
        `capabilities:derive: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
}
