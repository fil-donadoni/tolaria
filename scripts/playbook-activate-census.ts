#!/usr/bin/env bun
// `bun run playbook:activate-census --store <entries.jsonl>[,…]
// [--picks <policy-picks.json>] [--earlier <entries.jsonl>[,…]]` — the census
// of the store's `activate` decisions (issue #13539): per activation move
// kind and per Op of the ability's script, how many activation candidates
// the store holds, and the share the Generated Vector reads as their cost
// alone, as suspended mid-resolution, as equal to `pass` or to another
// candidate, and taken in response. `--picks` adds what the Playbook Policy
// picks instead, both ways, read off the private experiment's
// `python -m policy.picks` file; `--earlier` prints the report again for the
// decisions an earlier store held and for the ones added since (issue
// #13922). What each column means:
// `convex/gre/ai/playbook/activateReading.ts`; how to read it:
// `docs/guides/playbook-repo.md` § The census of activations.
//
// Two halves, as `playbook:holes`: the engine half rebuilds every `activate`
// entry inside the blade vitest config
// (`convex/gre/ai/blade/__tests__/playbook-activate-census.spec.ts`); this
// half checks the paths, spawns it and prints the report. It prints counts
// and shares only — never an entry — so its output may be quoted.
import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
    formatActivateCensusReport,
    type ActivateCensusReport,
} from "../convex/gre/ai/playbook/activateCensus";

const ENGINE_SPEC =
    "convex/gre/ai/blade/__tests__/playbook-activate-census.spec.ts";
const MAX_BUFFER = 256 * 1024 * 1024;

export type PlaybookActivateCensusArgs = {
    store: string[];
    /** The private experiment's picks file. */
    picks?: string;
    /** An earlier store's entries files, to split the report by. */
    earlier: string[];
};

/** `--store a,b [--picks f] [--earlier c,d]` → the files, or why not. */
export function parsePlaybookActivateCensusArgs(
    argv: readonly string[]
): PlaybookActivateCensusArgs {
    const store: string[] = [];
    const earlier: string[] = [];
    let picks: string | undefined;
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (flag !== "--store" && flag !== "--picks" && flag !== "--earlier") {
            throw new Error(`unknown argument ${flag}`);
        }
        if (value === undefined || value.startsWith("--")) {
            throw new Error(`${flag} needs a value`);
        }
        if (flag === "--picks") picks = value;
        else {
            (flag === "--store" ? store : earlier).push(
                ...value.split(",").filter(Boolean)
            );
        }
        i++;
    }
    if (store.length === 0) {
        throw new Error("--store <entries.jsonl>[,…] is required");
    }
    return picks === undefined ? { store, earlier } : { store, picks, earlier };
}

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookActivateCensusArgs(process.argv.slice(2));
    const store = args.store.map((f) => resolve(f));
    const earlier = args.earlier.map((f) => resolve(f));
    const picks = args.picks === undefined ? undefined : resolve(args.picks);
    for (const f of [...store, ...earlier, ...(picks ? [picks] : [])]) {
        if (!existsSync(f)) throw new Error(`no file at ${f}`);
    }
    const dir = mkdtempSync(join(tmpdir(), "playbook-activate-census-"));
    const outPath = join(dir, "census.json");
    const res = spawnSync(
        "bunx",
        ["vitest", "run", "--config", "vitest.blade.config.ts", ENGINE_SPEC],
        {
            cwd: root,
            encoding: "utf8",
            maxBuffer: MAX_BUFFER,
            env: {
                ...process.env,
                PLAYBOOK_ACTIVATE_CENSUS_STORE: store.join(","),
                PLAYBOOK_ACTIVATE_CENSUS_OUT: outPath,
                PLAYBOOK_ACTIVATE_CENSUS_PICKS: picks ?? "",
                PLAYBOOK_ACTIVATE_CENSUS_EARLIER: earlier.join(","),
            },
        }
    );
    if (res.status !== 0 || !existsSync(outPath)) {
        const logPath = join(dir, "engine-half.log");
        writeFileSync(logPath, `${res.stdout ?? ""}${res.stderr ?? ""}`);
        throw new Error(
            `the engine half failed (exit ${res.status}) — full log ${logPath}`
        );
    }
    const report = JSON.parse(
        readFileSync(outPath, "utf8")
    ) as ActivateCensusReport;
    rmSync(dir, { recursive: true, force: true });
    console.log(
        `store: ${report.entries} entries from ${store.length} file(s)`
    );
    console.log(formatActivateCensusReport(report));
}

if (import.meta.main) {
    try {
        main();
    } catch (error: unknown) {
        console.error(
            `playbook:activate-census: ${error instanceof Error ? error.message : String(error)}`
        );
        process.exit(1);
    }
}
