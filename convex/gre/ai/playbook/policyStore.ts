// The Playbook Policy's files, and the one rule that lets an answerer hold
// them (contract 7, PRD issue #13792, issue #13808).
//
// The private repository's export (`experiments/policy`, `python -m
// policy.export`, issue #13807) writes two files beside the store:
//
// - THE MODEL FILE (`policy-model.json`): the fitted ranking model as plain
//   trees (`PlaybookPolicyTree`), the columns they read once per family
//   (position, candidate, change), and `store`, the store it was fitted on;
// - THE CURVE FILE (`policy-curve.json`): the margin curve, `store` again,
//   and `modelSha256`, the SHA-256 of the model file's bytes — the two files
//   travel as a pair, which the service's `load --policy` checks.
//
// THE POLICY BELONGS TO ONE STORE, as the likeness curve does
// (`playbookCurveOfStore`): it is held only when both files name exactly the
// store the answerer indexed — the same digest of entry ids
// (`playbookStoreDigest`), the same catalogues, the same entry count.
// Otherwise it is not held, and every answer's `policy` is `null`.
//
// Only the structure is checked here, never what the trees learned: a model
// whose trees this build cannot walk to a leaf (a child out of range, a loop,
// a feature past the columns) is refused whole, with the reason. A model
// that reads deck identity columns is refused too: the question carries no
// deck (the chosen fit reads none, issue #12508).
//
// No model file ever crosses into this repository but the contract fixture's,
// whose trees are invented (`docs/guides/playbook-repo.md` § What never
// crosses back).

import { playbookStoreCatalogues, playbookStoreDigest } from "./calibration";
import type {
    PlaybookPolicy,
    PlaybookPolicyCurve,
    PlaybookPolicyTree,
} from "./contract";
import type { PlaybookEntry } from "./types";

/** The model file's `format` (`experiments/policy/policy/model.py`). */
export const PLAYBOOK_POLICY_MODEL_FORMAT = "tolaria-playbook/policy-model";

/** The curve file's `format` (`experiments/policy/policy/export.py`). */
export const PLAYBOOK_POLICY_CURVE_FORMAT = "tolaria-playbook/policy-curve";

/** The layout of both files this build reads. */
export const PLAYBOOK_POLICY_FORMAT_VERSION = 1;

/** The families a model's features are read in, in order. */
export const PLAYBOOK_POLICY_FAMILIES = [
    "position",
    "candidate",
    "change",
] as const;

/** The store a file was fitted on, as the export names it. */
export type PlaybookPolicyStore = {
    entriesSha256: string;
    catalogueVersions: string[];
    entries: number;
};

/** What an answerer reads of the model file; every other field the export
 *  writes (its provenance, the fit's settings, the check) is kept and never
 *  interpreted. */
export type PlaybookPolicyModelFile = {
    format: typeof PLAYBOOK_POLICY_MODEL_FORMAT;
    version: typeof PLAYBOOK_POLICY_FORMAT_VERSION;
    inputs: {
        families: string[];
        columns: string[];
        identity: string[];
        width: number;
    };
    store: PlaybookPolicyStore;
    trees: PlaybookPolicyTree[];
};

/** What an answerer reads of the curve file. */
export type PlaybookPolicyCurveFile = {
    format: typeof PLAYBOOK_POLICY_CURVE_FORMAT;
    version: typeof PLAYBOOK_POLICY_FORMAT_VERSION;
    store: PlaybookPolicyStore;
    /** SHA-256, hex, of the model file's bytes. */
    modelSha256: string;
    curve: PlaybookPolicyCurve;
};

/** The store `entries` are, as both files name theirs. */
export function playbookPolicyStoreOf(
    entries: readonly PlaybookEntry[]
): PlaybookPolicyStore {
    return {
        entriesSha256: playbookStoreDigest(entries),
        catalogueVersions: playbookStoreCatalogues(entries),
        entries: entries.length,
    };
}

function sameStore(a: PlaybookPolicyStore, b: PlaybookPolicyStore): boolean {
    return (
        a.entriesSha256 === b.entriesSha256 &&
        a.entries === b.entries &&
        a.catalogueVersions.length === b.catalogueVersions.length &&
        a.catalogueVersions.every((c, i) => c === b.catalogueVersions[i])
    );
}

const MISSING_TYPES: readonly string[] = ["None", "Zero", "NaN"];

/** Why `tree` cannot be walked over `width` features, or `null`. Every
 *  internal child comes after its parent (LightGBM numbers a node when it
 *  splits, after its parent), so a walk always ends at a leaf. */
export function playbookPolicyTreeProblem(
    tree: PlaybookPolicyTree,
    width: number
): string | null {
    const nodes = tree.split_feature.length;
    const lists: [string, readonly unknown[]][] = [
        ["threshold", tree.threshold],
        ["default_left", tree.default_left],
        ["missing_type", tree.missing_type],
        ["left", tree.left],
        ["right", tree.right],
    ];
    for (let l = 0; l < lists.length; l++) {
        const [name, list] = lists[l];
        if (list.length !== nodes) {
            return `${list.length} ${name} for ${nodes} nodes`;
        }
    }
    const leaves = nodes + 1;
    if (tree.leaf_value.length !== leaves) {
        return `${tree.leaf_value.length} leaves for ${nodes} nodes`;
    }
    if (!tree.leaf_value.every(Number.isFinite)) return "a leaf is not finite";
    for (let node = 0; node < nodes; node++) {
        const feature = tree.split_feature[node];
        if (!Number.isInteger(feature) || feature < 0 || feature >= width) {
            return `node ${node} splits on feature ${feature} of ${width}`;
        }
        if (!Number.isFinite(tree.threshold[node])) {
            return `node ${node}: threshold not finite`;
        }
        if (typeof tree.default_left[node] !== "boolean") {
            return `node ${node}: default_left not a boolean`;
        }
        if (!MISSING_TYPES.includes(tree.missing_type[node])) {
            return `node ${node}: missing type ${tree.missing_type[node]}`;
        }
        const children = [tree.left[node], tree.right[node]];
        for (let c = 0; c < children.length; c++) {
            const child = children[c];
            const fits = !Number.isInteger(child)
                ? false
                : child >= 0
                  ? child > node && child < nodes
                  : -child - 1 < leaves;
            if (!fits) return `node ${node}: child ${child}`;
        }
    }
    return null;
}

/** The Policy `model` and `curve` give over `entries` — held when both were
 *  fitted on exactly these entries and this build can walk every tree —
 *  or why not. */
export function playbookPolicyOfStore(
    model: PlaybookPolicyModelFile,
    curve: PlaybookPolicyCurveFile,
    entries: readonly PlaybookEntry[]
): { policy: PlaybookPolicy } | { refused: string } {
    if (
        model.format !== PLAYBOOK_POLICY_MODEL_FORMAT ||
        model.version !== PLAYBOOK_POLICY_FORMAT_VERSION
    ) {
        return {
            refused: `model format ${model.format} version ${model.version} (this build reads ${PLAYBOOK_POLICY_MODEL_FORMAT} version ${PLAYBOOK_POLICY_FORMAT_VERSION})`,
        };
    }
    if (
        curve.format !== PLAYBOOK_POLICY_CURVE_FORMAT ||
        curve.version !== PLAYBOOK_POLICY_FORMAT_VERSION
    ) {
        return {
            refused: `curve format ${curve.format} version ${curve.version} (this build reads ${PLAYBOOK_POLICY_CURVE_FORMAT} version ${PLAYBOOK_POLICY_FORMAT_VERSION})`,
        };
    }
    const { families, columns, identity, width } = model.inputs;
    if (
        families.length !== PLAYBOOK_POLICY_FAMILIES.length ||
        families.some((f, i) => f !== PLAYBOOK_POLICY_FAMILIES[i])
    ) {
        return { refused: `model families ${families.join(", ")}` };
    }
    if (identity.length > 0) {
        return {
            refused: `the model reads ${identity.length} deck identity columns, which no question carries`,
        };
    }
    if (new Set(columns).size !== columns.length) {
        return { refused: "the model names a column twice" };
    }
    if (width !== 3 * columns.length) {
        return {
            refused: `model width ${width} for ${columns.length} columns`,
        };
    }
    for (let t = 0; t < model.trees.length; t++) {
        const problem = playbookPolicyTreeProblem(model.trees[t], width);
        if (problem !== null) return { refused: `tree ${t}: ${problem}` };
    }
    const { intercept, slope, candidatesSlope } = curve.curve;
    if (![intercept, slope, candidatesSlope].every(Number.isFinite)) {
        return { refused: "the margin curve is not finite" };
    }
    const store = playbookPolicyStoreOf(entries);
    if (!sameStore(model.store, store)) {
        return { refused: "the model was fitted on another store" };
    }
    if (!sameStore(curve.store, store)) {
        return { refused: "the margin curve was fitted on another store" };
    }
    return {
        policy: {
            columns: columns.slice(),
            trees: model.trees,
            curve: { intercept, slope, candidatesSlope },
        },
    };
}
