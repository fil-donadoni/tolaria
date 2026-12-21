// `bun run playbook:activate-census` — the engine half (issue #13539). Not a
// test: a runner the script spawns, gated on the output path it is handed,
// for the reason `playbook-export.spec.ts` gives (the engine reaches
// `lib.dom`, which a `scripts/` entry cannot import). It reads the store's
// entries files, rebuilds every `activate` entry's position and writes the
// census.
//
// Env: PLAYBOOK_ACTIVATE_CENSUS_STORE=<entries.jsonl>[,…] (required),
// PLAYBOOK_ACTIVATE_CENSUS_OUT=<path> (required),
// PLAYBOOK_ACTIVATE_CENSUS_PICKS=<policy-picks.json> and
// PLAYBOOK_ACTIVATE_CENSUS_EARLIER=<entries.jsonl>[,…] (optional, issue
// #13922). Unset — every
// `bun run test:blade` — it skips. Behaviour is asserted in
// `playbook/__tests__/playbookActivateCensus.bot.test.ts`.
import { describe, expect, it } from "vitest";
import { parsePolicyPicks } from "../../playbook/activatePicks";
import { activateCensusReport } from "../../playbook/activateCensusReport";
import { playbookEntriesOfFiles } from "../../playbook/entriesFile";

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

const STORE = (ENV.PLAYBOOK_ACTIVATE_CENSUS_STORE ?? "")
    .split(",")
    .filter(Boolean);
const OUT = ENV.PLAYBOOK_ACTIVATE_CENSUS_OUT;
const PICKS = ENV.PLAYBOOK_ACTIVATE_CENSUS_PICKS || undefined;
const EARLIER = (ENV.PLAYBOOK_ACTIVATE_CENSUS_EARLIER ?? "")
    .split(",")
    .filter(Boolean);

describe.runIf(Boolean(OUT && STORE.length > 0))(
    "playbook activate census — engine half",
    () => {
        it("reads every activate entry's activations", async () => {
            const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
                readFileSync: (p: string, e: "utf8") => string;
                writeFileSync: (p: string, d: string) => void;
            };
            const read = (names: readonly string[]) =>
                playbookEntriesOfFiles(
                    names.map((name) => ({
                        name,
                        text: fs.readFileSync(name, "utf8"),
                    }))
                );
            const entries = read(STORE);
            const report = activateCensusReport(entries, {
                ...(PICKS === undefined
                    ? {}
                    : {
                          picks: parsePolicyPicks(
                              fs.readFileSync(PICKS, "utf8")
                          ),
                      }),
                ...(EARLIER.length === 0
                    ? {}
                    : {
                          earlier: new Set(
                              read(EARLIER).map((e) => e.verdictId)
                          ),
                      }),
            });
            fs.writeFileSync(OUT as string, JSON.stringify(report));
            expect(report.entries).toBe(entries.length);
        }, 3_600_000);
    }
);
