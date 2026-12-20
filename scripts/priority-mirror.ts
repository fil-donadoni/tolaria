#!/usr/bin/env bun
/**
 * `bun run priority:mirror [--dry-run]` — copy every top-level issue's board
 * `Priority` onto all its open descendants, clearing it where the root has
 * none (issue #13737, `lib/priority-mirror.ts`). `gaps:sync` runs the same
 * pass after every batch; this is the owner's way to apply a re-prioritised
 * PRD at once. `--dry-run` reads the tree and the board and writes nothing.
 * Exits 1 on a failed read or write.
 */

import { mirrorPriorities } from "./lib/priority-mirror";

const dryRun = process.argv.includes("--dry-run");
try {
    mirrorPriorities({ dryRun, log: (line) => console.log(line) });
} catch (err) {
    console.error(
        `priority:mirror: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
}
