// `bun run playbook:holes` — the engine half (issue #12049). Not a test: a
// runner the script spawns, gated on the output path it is handed, for the
// reason `playbook-export.spec.ts` gives (the engine reaches `lib.dom`, which
// a `scripts/` entry cannot import). It reads the store's entries files,
// asks every `must` entry's root question of the store's kinds, reads the
// recorded decisions' Playbook readings, and writes the census.
//
// Env: PLAYBOOK_HOLES_STORE=<entries.jsonl>[,…] (required),
// PLAYBOOK_HOLES_OUT=<path> (required), PLAYBOOK_HOLES_RECORDS=<records.jsonl>[,…].
// Unset — every `bun run test:blade` — it skips. Behaviour is asserted in
// `playbook/__tests__/playbookHoles.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { playbookStoreKinds } from "../../playbook/contract";
import { playbookEntriesOfFiles } from "../../playbook/entriesFile";
import {
    playbookHoleCensus,
    playbookReadingsOfRecordLines,
} from "../../playbook/holes";
import { bladePlaybookQuestions } from "../playbookHoles";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const STORE = (ENV.PLAYBOOK_HOLES_STORE ?? "").split(",").filter(Boolean);
const RECORDS = (ENV.PLAYBOOK_HOLES_RECORDS ?? "").split(",").filter(Boolean);
const OUT = ENV.PLAYBOOK_HOLES_OUT;

describe.runIf(Boolean(OUT && STORE.length > 0))(
    "playbook holes — engine half",
    () => {
        it("counts the questions refused per missing kind", async () => {
            const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
                readFileSync: (p: string, e: "utf8") => string;
                writeFileSync: (p: string, d: string) => void;
            };
            const entries = playbookEntriesOfFiles(
                STORE.map((name) => ({
                    name,
                    text: fs.readFileSync(name, "utf8"),
                }))
            );
            const census = playbookHoleCensus({
                storeKinds: playbookStoreKinds(entries),
                must: bladePlaybookQuestions(),
                recorded: RECORDS.flatMap((name) =>
                    playbookReadingsOfRecordLines(
                        name,
                        fs.readFileSync(name, "utf8")
                    )
                ),
            });
            fs.writeFileSync(
                OUT as string,
                JSON.stringify({ entries: entries.length, census })
            );
            expect(census.mustAsked).toBeGreaterThan(0);
        }, 600_000);
    }
);
