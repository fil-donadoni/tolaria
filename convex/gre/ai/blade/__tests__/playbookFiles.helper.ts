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
// The Playbook Policy (contract 7, issue #13809) rides beside them too: a
// directory holding the private export's `policy-model.json` and
// `policy-curve.json` makes the in-memory Playbook propose as the remote one
// does — the Policy's top candidate, its pull off the margin curve — the
// Brain + Policy arm the `must` floor is read under
// (`BLADE_PLAYBOOK_POLICY`). It is held only over the store both files name,
// the curve only beside the model whose bytes it names, as the service holds
// them; otherwise the run stops rather than read nothing. A directory holding
// only the measurement export (`policy.export --unserved`: the
// `unserved-policy-*.json` pair, written through a red suite, never served)
// is read too, and the run's header says so.
//
// `node:fs` is imported dynamically, as `verdict-search.spec.ts` writes its
// report: the blade module graph is typed for the browser.

import {
    playbookCalibrationOfText,
    playbookCurveOfStore,
} from "../../playbook/calibration";
import type { Playbook } from "../../playbook/consult";
import type { PlaybookPolicy } from "../../playbook/contract";
import {
    playbookPolicyOfStore,
    type PlaybookPolicyCurveFile,
    type PlaybookPolicyModelFile,
} from "../../playbook/policyStore";
import { sha256Hex } from "../../verdicts/sha256";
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

/** The Policy the export wrote in `dir`, held over `entries`, or a thrown
 *  error naming why not. */
function policyOfDir(
    fs: NodeFs,
    dir: string,
    entries: Parameters<typeof playbookPolicyOfStore>[2]
): { policy: PlaybookPolicy; unserved: boolean } {
    const base = dir.replace(/\/+$/, "");
    const unserved = !fs.existsSync(`${base}/policy-model.json`);
    const prefix = unserved ? `${base}/unserved-` : `${base}/`;
    const modelPath = `${prefix}policy-model.json`;
    const curvePath = `${prefix}policy-curve.json`;
    const modelText = fs.readFileSync(modelPath, "utf8");
    const curve = JSON.parse(
        fs.readFileSync(curvePath, "utf8")
    ) as PlaybookPolicyCurveFile;
    if (curve.modelSha256 !== sha256Hex(modelText)) {
        throw new Error(
            `${curvePath} names another model than ${modelPath}: export both files again, together`
        );
    }
    const held = playbookPolicyOfStore(
        JSON.parse(modelText) as PlaybookPolicyModelFile,
        curve,
        entries
    );
    if ("refused" in held) {
        throw new Error(`the Policy in ${dir} is not held: ${held.refused}`);
    }
    return { policy: held.policy, unserved };
}

type NodeFs = {
    readFileSync: (p: string, e: "utf8") => string;
    existsSync: (p: string) => boolean;
};

export async function playbookOfEnv(
    value: string | undefined,
    calibrationPath?: string,
    policyDir?: string
): Promise<EnvPlaybook> {
    const files = (value ?? "").split(",").filter(Boolean);
    if (files.length === 0) return { line: "" };
    const fs = (await import(/* @vite-ignore */ "node" + ":fs")) as NodeFs;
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
    const held = policyDir ? policyOfDir(fs, policyDir, entries) : undefined;
    const policy = held?.policy;
    const reading = policy
        ? `Policy ${policyDir}${held?.unserved ? " (UNSERVED: a measurement export through a red suite)" : ""} (${policy.trees.length} trees, margin slope ${policy.curve.slope.toFixed(3)}): the Policy proposes, the likeness reading pulls nothing`
        : calibration
          ? `curve ${calibrationPath} (slope ${calibration.slope.toFixed(3)}, fitted on ${calibration.counts.entries} entries)`
          : "no curve: proposals pull nothing";
    return {
        playbook: inMemoryPlaybook(
            entries,
            calibration?.k ?? DEFAULT_PLAYBOOK_NEIGHBOURS,
            calibration,
            policy
        ),
        line: `Playbook: ${entries.length} entries from ${files.join(", ")}; catalogue ${catalogues.join(", ")}; ${reading}`,
    };
}
