// The Policy's two files read from the directory the private export wrote
// (issue #13809), for every measurement that reads it in process: the blade
// runners (`playbookFiles.helper.ts`) and the paired games
// (`scripts/playbook-synthetic-worker.ts`, issue #13712). It is held only over
// the store both files name, the curve only beside the model whose bytes it
// names, as the service holds them; otherwise the run stops rather than read
// nothing. A directory holding only the measurement export
// (`policy.export --unserved`: the `unserved-policy-*.json` pair, written
// through a red suite, never served) is read too, and the caller says so.
//
// The file reader is handed in: the blade module graph is typed for the
// browser and imports no `node:fs`.

import { sha256Hex } from "../verdicts/sha256";
import type { PlaybookPolicy } from "./contract";
import {
    playbookPolicyOfStore,
    type PlaybookPolicyCurveFile,
    type PlaybookPolicyModelFile,
} from "./policyStore";
import type { PlaybookEntry } from "./types";

export type PolicyFileReader = {
    readFileSync: (p: string, e: "utf8") => string;
    existsSync: (p: string) => boolean;
};

/** The Policy the export wrote in `dir`, held over `entries`, or a thrown
 *  error naming why not. */
export function playbookPolicyOfDir(
    fs: PolicyFileReader,
    dir: string,
    entries: readonly PlaybookEntry[]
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
