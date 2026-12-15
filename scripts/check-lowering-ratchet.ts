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
import { ORIGIN_BASE } from "./lib/branches";
import {
    LOWERING_DISPOSITIONS_PATH,
    pendingAdditions,
} from "./lib/lowering-ratchet";
import { dispositionRevisions } from "./lib/lowering-revisions";

const baseArg = process.argv.find((a) => a.startsWith("--base="));
const base = baseArg ? baseArg.slice("--base=".length) : ORIGIN_BASE;
const { before, after } = await dispositionRevisions(process.cwd(), base);
const { added, newTables } = pendingAdditions(before, after);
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
