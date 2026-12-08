#!/usr/bin/env bun
// `bun run playbook:holes --store <entries.jsonl>[,…] [--records <records.jsonl>[,…]]`
// — the census of the Playbook's holes (ADR 0187 Amendment III point 4,
// issue #12049): per move kind the store holds no entry of, how many
// questions it refused, from the `must` tier and from recorded decisions
// (root decision records, one JSON object per line). How to read it:
// `docs/guides/playbook-repo.md` § The census of holes.
//
// Two halves, as `playbook:export`: the engine half builds every `must`
// entry's root inside the blade vitest config
// (`convex/gre/ai/blade/__tests__/playbook-holes.spec.ts` — the engine
// reaches `lib.dom`, which a `scripts/` entry cannot import); this half
// checks the paths, spawns it and prints the report. It prints counts and
// kinds only — never an entry — so its output may be quoted.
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
    formatPlaybookHoleCensus,
    type PlaybookHoleCensus,
} from "../convex/gre/ai/playbook/holes";

const ENGINE_SPEC = "convex/gre/ai/blade/__tests__/playbook-holes.spec.ts";
const MAX_BUFFER = 256 * 1024 * 1024;

/** `--store a,b --records c` → the two lists, or why not. */
export function parsePlaybookHolesArgs(argv: readonly string[]): {
    store: string[];
    records: string[];
} {
    const out = { store: [] as string[], records: [] as string[] };
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (flag !== "--store" && flag !== "--records") {
            throw new Error(`unknown argument ${flag}`);
        }
        if (value === undefined || value.startsWith("--")) {
            throw new Error(`${flag} needs a value`);
        }
        const list = value.split(",").filter(Boolean);
        if (flag === "--store") out.store.push(...list);
        else out.records.push(...list);
        i++;
    }
    if (out.store.length === 0) {
        throw new Error("--store <entries.jsonl>[,…] is required");
    }
    return out;
}

function main(): void {
    const root = process.cwd();
    const args = parsePlaybookHolesArgs(process.argv.slice(2));
    const store = args.store.map((f) => resolve(f));
    const records = args.records.map((f) => resolve(f));
    for (const f of [...store, ...records]) {
        if (!existsSync(f)) throw new Error(`no file at ${f}`);
    }
    const dir = mkdtempSync(join(tmpdir(), "playbook-holes-"));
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
                PLAYBOOK_HOLES_STORE: store.join(","),
                PLAYBOOK_HOLES_RECORDS: records.join(","),
                PLAYBOOK_HOLES_OUT: outPath,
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
        census: PlaybookHoleCensus;
    };
    rmSync(dir, { recursive: true, force: true });
    console.log(`store: ${entries} entries from ${store.length} file(s)`);
    console.log(formatPlaybookHoleCensus(census));
}

if (import.meta.main) {
    try {
        main();
    } catch (error: unknown) {
        console.error(
            `playbook:holes: ${error instanceof Error ? error.message : String(error)}`
        );
        process.exit(1);
    }
}
