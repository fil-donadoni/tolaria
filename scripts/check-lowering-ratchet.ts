#!/usr/bin/env bun
/**
 * `check:lowering-ratchet` — refuse a diff that parks a state field as
 * `inexpressible` behind an issue number (ADR 0189, issue #12485). See
 * `scripts/lib/lowering-ratchet.ts` for why the diff, and only the diff, can
 * see it.
 *
 * Compares the working tree against its merge base with the base branch
 * (`--base=<ref>` overrides). On the base tip the two are one revision and it
 * passes: a diff guard, never a health step.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ORIGIN_BASE } from "./lib/branches";
import {
    LOWERING_DISPOSITIONS_PATH,
    pendingAdditions,
    type DispositionModule,
} from "./lib/lowering-ratchet";

const git = (...args: string[]): string =>
    execFileSync("git", args, {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
    });
const load = async (path: string): Promise<DispositionModule> =>
    (await import(pathToFileURL(path).href)) as DispositionModule;

const baseArg = process.argv.find((a) => a.startsWith("--base="));
const base = baseArg ? baseArg.slice("--base=".length) : ORIGIN_BASE;
const mergeBase = git("merge-base", base, "HEAD").trim();

const dir = mkdtempSync(join(tmpdir(), "lowering-ratchet-"));
let before: DispositionModule;
try {
    const copy = join(dir, "base.ts");
    writeFileSync(
        copy,
        git("show", `${mergeBase}:${LOWERING_DISPOSITIONS_PATH}`)
    );
    before = await load(copy);
} finally {
    rmSync(dir, { recursive: true, force: true });
}
const { added, newTables } = pendingAdditions(
    before,
    await load(resolve(LOWERING_DISPOSITIONS_PATH))
);
for (const table of newTables)
    console.log(
        `check:lowering-ratchet: ${table} is a new table — its pending rows are its starting baseline`
    );
if (added.length === 0) {
    console.log("✓ check:lowering-ratchet: no field was parked as pending");
    process.exit(0);
}
console.error(
    `✗ check:lowering-ratchet: ${added.length} field(s) newly parked as \`inexpressible\` behind an issue in ${LOWERING_DISPOSITIONS_PATH}: ` +
        `${added.map((a) => `${a.table}.${a.key}`).join(", ")}.\n` +
        "  The pending rows only shrink (ADR 0189). The PR that adds a field lowers it " +
        "(`lowered`: a spec field, the lowering, the builder seed, its specimen in the " +
        "round-trip test), or states why it is `inert`, or — for the rare field the spec " +
        "can never carry — a permanent `outOfScope` reason."
);
process.exit(1);
