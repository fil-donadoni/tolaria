// The Policy pair read from its export directory (issue #13712): the served
// names first, the measurement export's only without them, and never a curve
// beside a model whose bytes it does not name.

import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../verdicts/sha256";
import { playbookPolicyOfDir } from "../policyFiles";
import {
    PLAYBOOK_POLICY_CURVE_FORMAT,
    PLAYBOOK_POLICY_FAMILIES,
    PLAYBOOK_POLICY_FORMAT_VERSION,
    PLAYBOOK_POLICY_MODEL_FORMAT,
    playbookPolicyStoreOf,
} from "../policyStore";

const STORE = playbookPolicyStoreOf([]);

function pair(leaf: number, store = STORE): { model: string; curve: string } {
    const model = JSON.stringify({
        format: PLAYBOOK_POLICY_MODEL_FORMAT,
        version: PLAYBOOK_POLICY_FORMAT_VERSION,
        inputs: {
            families: [...PLAYBOOK_POLICY_FAMILIES],
            columns: ["a"],
            identity: [],
            width: 3,
        },
        store,
        trees: [
            {
                split_feature: [0],
                threshold: [0.5],
                default_left: [true],
                missing_type: ["None"],
                left: [-1],
                right: [-2],
                leaf_value: [leaf, 0],
            },
        ],
    });
    return {
        model,
        curve: JSON.stringify({
            format: PLAYBOOK_POLICY_CURVE_FORMAT,
            version: PLAYBOOK_POLICY_FORMAT_VERSION,
            store,
            modelSha256: sha256Hex(model),
            curve: { intercept: 0, slope: 1, candidatesSlope: 0 },
        }),
    };
}

function reader(files: Record<string, string>) {
    return {
        existsSync: (p: string) => p in files,
        readFileSync: (p: string) => {
            if (!(p in files)) throw new Error(`no such file ${p}`);
            return files[p];
        },
    };
}

const served = pair(1);
const unserved = pair(2);

describe("the Policy read from its export directory (issue #13712)", () => {
    it("reads the served pair before the measurement export's", () => {
        const read = playbookPolicyOfDir(
            reader({
                "d/policy-model.json": served.model,
                "d/policy-curve.json": served.curve,
                "d/unserved-policy-model.json": unserved.model,
                "d/unserved-policy-curve.json": unserved.curve,
            }),
            "d/",
            []
        );
        expect(read.unserved).toBe(false);
        expect(read.policy.trees[0].leaf_value[0]).toBe(1);
    });

    it("reads the measurement export alone, and says so", () => {
        const read = playbookPolicyOfDir(
            reader({
                "d/unserved-policy-model.json": unserved.model,
                "d/unserved-policy-curve.json": unserved.curve,
            }),
            "d",
            []
        );
        expect(read.unserved).toBe(true);
        expect(read.policy.trees[0].leaf_value[0]).toBe(2);
    });

    it("refuses a curve naming another model, and a pair fitted on another store", () => {
        expect(() =>
            playbookPolicyOfDir(
                reader({
                    "d/policy-model.json": served.model,
                    "d/policy-curve.json": unserved.curve,
                }),
                "d",
                []
            )
        ).toThrow(/names another model/);
        const other = pair(1, { ...STORE, entries: 9 });
        expect(() =>
            playbookPolicyOfDir(
                reader({
                    "d/policy-model.json": other.model,
                    "d/policy-curve.json": other.curve,
                }),
                "d",
                []
            )
        ).toThrow(/fitted on another store/);
    });
});
