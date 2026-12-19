#!/usr/bin/env bun
// `bun run playbook:activate-census --store <entries.jsonl>[,…]` — the census
// of the store's `activate` decisions (issue #13539): per activation move
// kind and per Op of the ability's script, how many activation candidates
// the store holds, and the share the Generated Vector reads as their cost
// alone, as suspended mid-resolution, as equal to `pass` or to another
// candidate, and taken in response. What each column means:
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
    formatPlaybookActivateCensus,
    type ActivateCensus,
} from "../convex/gre/ai/playbook/activateCensus";

const ENGINE_SPEC =
    "convex/gre/ai/blade/__tests__/playbook-activate-census.spec.ts";
const MAX_BUFFER = 256 * 1024 * 1024;

/** `--store a,b` → the store files, or why not. */
export function parsePlaybookActivateCensusArgs(argv: readonly string[]): {
    store: string[];
} {
    const store: string[] = [];
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (flag !== "--store") throw new Error(`unknown argument ${flag}`);
        if (value === undefined || value.startsWith("--")) {
            throw new Error(`${flag} needs a value`);
        }
        store.push(...value.split(",").filter(Boolean));
        i++;
    }
    if (store.length === 0) {
        throw new Error("--store <entries.jsonl>[,…] is required");
    }
    return { store };
}

function main(): void {
    const root = process.cwd();
    const store = parsePlaybookActivateCensusArgs(
        process.argv.slice(2)
    ).store.map((f) => resolve(f));
    for (const f of store) {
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
    const { entries, census } = JSON.parse(readFileSync(outPath, "utf8")) as {
        entries: number;
        census: ActivateCensus;
    };
    rmSync(dir, { recursive: true, force: true });
    console.log(`store: ${entries} entries from ${store.length} file(s)`);
    console.log(formatPlaybookActivateCensus(census));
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
