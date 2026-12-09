// The Playbook a blade runner is handed by its environment (ADR 0187): a
// comma-separated list of entries files — the JSON Lines the service loads —
// read into an in-memory Playbook. Shared by the `must` tier
// (`BLADE_PLAYBOOK`, `bladeShardRunner.helper.ts`) and the verdict search
// (`BLADE_VERDICT_SEARCH_PLAYBOOK`, `verdict-search.spec.ts`), so both arms of
// a reading answer from the same store the same way.
//
// The store's fitted curve (issue #12048) rides beside it: a calibration file
// (`playbook:export` writes one next to the entries) gives every proposal its
// pull; with none, proposals are read and pull nothing.
//
// `node:fs` is imported dynamically, as `verdict-search.spec.ts` writes its
// report: the blade module graph is typed for the browser.

import {
    playbookCalibrationOfText,
    playbookCurveOfStore,
} from "../../playbook/calibration";
import type { Playbook } from "../../playbook/consult";
import { playbookEntriesOfFiles } from "../../playbook/entriesFile";
import {
    DEFAULT_PLAYBOOK_NEIGHBOURS,
    inMemoryPlaybook,
} from "../../playbook/inMemory";

export type EnvPlaybook = {
    /** `undefined` when the variable names no file. */
    playbook?: Playbook;
    /** One line naming the store, for the run's header; `""` with none. */
    line: string;
};

export async function playbookOfEnv(
    value: string | undefined,
    calibrationPath?: string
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
    const calibration = calibrationPath
        ? playbookCalibrationOfText(
              fs.readFileSync(calibrationPath, "utf8"),
              calibrationPath
          )
        : undefined;
    // A curve is read only over the store it was fitted on (issue #12062):
    // handed beside other entries it would pull nothing, silently — so a
    // measurement refuses it instead.
    if (calibration && playbookCurveOfStore(calibration, entries) === null) {
        throw new Error(
            `${calibrationPath} was fitted on another store than ${files.join(", ")}: name the entries file that export wrote (its --out, which holds the whole store since issue #12172) and nothing else`
        );
    }
    return {
        playbook: inMemoryPlaybook(
            entries,
            calibration?.k ?? DEFAULT_PLAYBOOK_NEIGHBOURS,
            calibration
        ),
        line: `Playbook: ${entries.length} entries from ${files.join(", ")}; catalogue ${catalogues.join(", ")}; ${calibration ? `curve ${calibrationPath} (slope ${calibration.slope.toFixed(3)}, fitted on ${calibration.counts.entries} entries)` : "no curve: proposals pull nothing"}`,
    };
}
