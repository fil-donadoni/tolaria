#!/usr/bin/env bun
// `bun run verdicts:gate1` — the Gate 1 report (PRD issue #10083): over the
// Reference Judge's first 50 counted Rationale decompositions, the Factor
// vocabulary's size, the share of conditional dominance, the residue, the
// Deck Needs dependency and the correction rate, and whether the gate passes.
// Other testers' Rationales are reported apart, as tests of the vocabulary.
//
// `-- --close` is the owner's explicit act of closing the vocabulary: it
// writes the sample's Factors as the closed, named list to
// `convex/gre/ai/verdicts/factorVocabulary.json`, which the proposal door
// then enforces. Commit that file through a PR like any other change.
//
// Read-only on the Verdict Store: it needs this machine's reader key. The
// mechanism: `convex/gre/ai/verdicts/gate1.ts`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
    FACTOR_VOCABULARY_PATH,
    closedVocabularyJson,
    parseFactorVocabulary,
} from "../convex/gre/ai/verdicts/factorVocabulary";
import {
    closeVocabulary,
    formatGate1Report,
    gate1Report,
} from "../convex/gre/ai/verdicts/gate1";
import { parseReferenceJudgeConfig } from "../convex/gre/ai/verdicts/grade";
import {
    ALIAS_OBJECT_PREFIX,
    VerdictStoreIntegrityError,
    decodeAliasObject,
    readStoredDecompositions,
} from "../convex/verdictStore";
import { machineVerdictStoreReader } from "./lib/verdict-store";

async function main(): Promise<void> {
    const root = process.cwd();
    const close = process.argv.slice(2).includes("--close");
    const reader = machineVerdictStoreReader();

    const decompositions = await readStoredDecompositions(reader);
    const aliasNames = await reader.list(ALIAS_OBJECT_PREFIX);
    const aliases = await Promise.all(
        aliasNames.map(async (name) => {
            const bytes = await reader.get(name);
            if (bytes === null) {
                throw new VerdictStoreIntegrityError(
                    name,
                    "listed but not readable"
                );
            }
            return decodeAliasObject(name, bytes);
        })
    );
    const config = JSON.parse(
        readFileSync(join(root, "tolaria.config.json"), "utf8")
    ) as Record<string, unknown>;
    const vocabularyPath = join(root, FACTOR_VOCABULARY_PATH);
    const vocabularyRaw = JSON.parse(
        readFileSync(vocabularyPath, "utf8")
    ) as Record<string, unknown>;

    const report = gate1Report({
        decompositions,
        aliases,
        referenceJudge: parseReferenceJudgeConfig(config.referenceJudge),
        vocabulary: parseFactorVocabulary(vocabularyRaw),
    });
    console.log(formatGate1Report(report));
    if (!close) return;

    const closed = closeVocabulary(report);
    writeFileSync(
        vocabularyPath,
        closedVocabularyJson(closed, String(vocabularyRaw.$comment ?? ""))
    );
    console.log(
        `\nverdicts:gate1: closed the vocabulary at ${closed.factors.length} Factors over ${closed.closedOver} Rationales → ${FACTOR_VOCABULARY_PATH} (commit it through a PR)`
    );
}

main().catch((error: unknown) => {
    console.error(
        `verdicts:gate1: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
