// The Playbook a blade runner is handed by its environment (ADR 0187): a
// comma-separated list of entries files — the JSON Lines the service loads —
// read into an in-memory Playbook. Shared by the `must` tier
// (`BLADE_PLAYBOOK`, `bladeShardRunner.helper.ts`) and the verdict search
// (`BLADE_VERDICT_SEARCH_PLAYBOOK`, `verdict-search.spec.ts`), so both arms of
// a reading answer from the same store the same way.
//
// `node:fs` is imported dynamically, as `verdict-search.spec.ts` writes its
// report: the blade module graph is typed for the browser.

import type { Playbook } from "../../playbook/consult";
import { playbookEntriesOfFiles } from "../../playbook/entriesFile";
import { inMemoryPlaybook } from "../../playbook/inMemory";

export type EnvPlaybook = {
    /** `undefined` when the variable names no file. */
    playbook?: Playbook;
    /** One line naming the store, for the run's header; `""` with none. */
    line: string;
};

export async function playbookOfEnv(
    value: string | undefined
): Promise<EnvPlaybook> {
    const files = (value ?? "").split(",").filter(Boolean);
    if (files.length === 0) return { line: "" };
    const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as {
        readFileSync: (p: string, e: "utf8") => string;
    };
    const entries = playbookEntriesOfFiles(
        files.map((name) => ({ name, text: fs.readFileSync(name, "utf8") }))
    );
    const catalogues = [...new Set(entries.map((e) => e.catalogueVersion))];
    return {
        playbook: inMemoryPlaybook(entries),
        line: `Playbook: ${entries.length} entries from ${files.join(", ")}; catalogue ${catalogues.join(", ")}`,
    };
}
