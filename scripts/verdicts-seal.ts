#!/usr/bin/env bun
// `bun run verdicts:seal` — every promotable player Verdict the Verdict Lock
// does not name is named in its `sealedIds` (issue #13801): the Sealed Exam,
// in no corpus and no pack, so nothing reads it before it is opened. Writes
// the lock alone; needs only the reader key. Idempotent. The mechanism:
// `lib/verdict-promotion-run.ts`.
import { runVerdictsSeal, vitestEngineStep } from "./lib/verdict-promotion-run";
import { machineVerdictStoreReader } from "./lib/verdict-store";

async function main(): Promise<void> {
    const root = process.cwd();
    const outcome = await runVerdictsSeal({
        root,
        reader: machineVerdictStoreReader(),
        engineStep: vitestEngineStep(root),
    });
    console.log(outcome.text);
}

main().catch((error: unknown) => {
    console.error(
        `verdicts:seal: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
});
