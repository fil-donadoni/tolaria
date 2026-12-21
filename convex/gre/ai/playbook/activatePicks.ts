// What the Playbook Policy picks instead (issue #13922), both ways, read off
// the private experiment's picks file (`python -m policy.picks`: per seed and
// read decision, the candidate the chosen fit's fold puts on top):
//
// - WHEN THE RIGHT MOVE IS AN ACTIVATION: the Policy's pick by the class of
//   its move — right, `pass`, another activation, a cast, a land, other —
//   per ability kind and per Op of the right activation, and in response or
//   not;
// - WHEN IT IS NOT and the Policy picks an activation: how often, per
//   Decision Class.
//
// Every count is over READS: one decision read on one seed. A share is the
// mean over the seeds. Aggregates only — never an entry — so its output may
// be quoted (`docs/guides/playbook-repo.md` § What never crosses back). Pure:
// the report and the tests read it.

import type { Move } from "../../moves";
import { CLASS_OF_MOVE_KIND } from "../verdicts/coverage";

/** The format the private experiment writes (`policy/picks.py`). */
export const POLICY_PICKS_FORMAT = "tolaria-playbook/policy-picks";

/** One decision read on one seed: the candidate index on top. */
export type PolicyPick = {
    seed: number;
    entryId: string;
    pick: number;
    tied: boolean;
};

export type PolicyPicks = { seeds: number[]; picks: PolicyPick[] };

/** The picks file's text, or why it is not one. */
export function parsePolicyPicks(text: string): PolicyPicks {
    const doc = JSON.parse(text) as {
        format?: unknown;
        seeds?: unknown;
        picks?: unknown;
    };
    if (doc.format !== POLICY_PICKS_FORMAT) {
        throw new Error(
            `not a picks file: format ${JSON.stringify(doc.format)}, expected ${POLICY_PICKS_FORMAT}`
        );
    }
    if (!Array.isArray(doc.seeds) || !Array.isArray(doc.picks)) {
        throw new Error("picks file without seeds or picks");
    }
    return {
        seeds: doc.seeds as number[],
        picks: doc.picks as PolicyPick[],
    };
}

/** What a picked candidate is, by its move's Decision Class. */
export type PickClass =
    | "right"
    | "pass"
    | "activation"
    | "cast"
    | "land"
    | "other";

export const PICK_CLASSES: readonly PickClass[] = [
    "right",
    "pass",
    "activation",
    "cast",
    "land",
    "other",
];

/** The class of a candidate move kind, as the pick table names it. */
export function pickClassOfMoveKind(kind: string): Exclude<PickClass, "right"> {
    const cls = (CLASS_OF_MOVE_KIND as Record<string, string | undefined>)[
        kind
    ];
    if (cls === "pass") return "pass";
    if (cls === "activate") return "activation";
    if (cls === "cast") return "cast";
    if (cls === "land-drop") return "land";
    return "other";
}

/** A decision as the pick table reads it. */
export type PickDecision = {
    id: string;
    decisionClass: string;
    /** The move kind of each candidate, in candidate order. */
    kinds: Move["kind"][] | string[];
    rightIndexes: readonly number[];
    /** The stack was non-empty; null when the position was not rebuilt. */
    inResponse: boolean | null;
    /** The activation readings by candidate index, where the decision was
     *  rebuilt (`activate` entries). */
    activations: ReadonlyMap<number, { kind: string; ops: readonly string[] }>;
};

/** The Op label of a right activation whose decision was not rebuilt. */
export const NOT_REBUILT_OPS = "(not rebuilt)";

/** One kind, Op or class and the reads it holds. */
export type PickRow = {
    name: string;
    /** Distinct decisions counted here. */
    decisions: number;
    /** Decision × seed reads, the denominator of every share. */
    reads: number;
    /** Of the reads, the pick by class. */
    picked: Record<PickClass, number>;
    /** Of the reads, the pick was drawn among tied candidates. */
    tied: number;
};

export type ActivatePicks = {
    seeds: number[];
    /** Decisions of the picks file the store does not hold. */
    unknown: number;
    /** The right move is an activation. */
    whenRight: {
        total: PickRow;
        kinds: PickRow[];
        ops: PickRow[];
        response: PickRow[];
    };
    /** The right move is not an activation, and an activation is a
     *  candidate: `picked.activation` is the Policy picking one anyway. */
    whenNot: { total: PickRow; classes: PickRow[] };
};

function emptyRow(name: string): PickRow {
    return {
        name,
        decisions: 0,
        reads: 0,
        picked: {
            right: 0,
            pass: 0,
            activation: 0,
            cast: 0,
            land: 0,
            other: 0,
        },
        tied: 0,
    };
}

function rowOf(map: Map<string, PickRow>, name: string): PickRow {
    let row = map.get(name);
    if (!row) {
        row = emptyRow(name);
        map.set(name, row);
    }
    return row;
}

function sorted(map: Map<string, PickRow>): PickRow[] {
    return [...map.values()].sort(
        (a, b) => b.decisions - a.decisions || (a.name < b.name ? -1 : 1)
    );
}

function addReads(
    row: PickRow,
    d: PickDecision,
    reads: readonly PolicyPick[]
): void {
    row.decisions++;
    const right = new Set(d.rightIndexes);
    for (let i = 0; i < reads.length; i++) {
        const r = reads[i];
        row.reads++;
        if (r.tied) row.tied++;
        const cls: PickClass = right.has(r.pick)
            ? "right"
            : pickClassOfMoveKind(String(d.kinds[r.pick]));
        row.picked[cls]++;
    }
}

/** The pick table over `decisions`, read off `picks`: a decision with no
 *  pick is left out, a pick naming no decision is counted as `unknown`. */
export function playbookActivatePicks(
    decisions: readonly PickDecision[],
    picks: PolicyPicks
): ActivatePicks {
    const readsOf = new Map<string, PolicyPick[]>();
    for (let i = 0; i < picks.picks.length; i++) {
        const p = picks.picks[i];
        let list = readsOf.get(p.entryId);
        if (!list) {
            list = [];
            readsOf.set(p.entryId, list);
        }
        list.push(p);
    }
    const held = new Set(decisions.map((d) => d.id));
    let unknown = 0;
    readsOf.forEach((_, id) => {
        if (!held.has(id)) unknown++;
    });

    const rightTotal = emptyRow("total");
    const kinds = new Map<string, PickRow>();
    const ops = new Map<string, PickRow>();
    const response = new Map<string, PickRow>();
    const notTotal = emptyRow("total");
    const classes = new Map<string, PickRow>();

    for (let i = 0; i < decisions.length; i++) {
        const d = decisions[i];
        const reads = readsOf.get(d.id);
        if (!reads) continue;
        const isActivation = (j: number) =>
            pickClassOfMoveKind(String(d.kinds[j])) === "activation";
        const rightActivations = d.rightIndexes.filter(isActivation);
        if (rightActivations.length > 0) {
            addReads(rightTotal, d, reads);
            const kindNames = new Set<string>();
            const opNames = new Set<string>();
            for (let k = 0; k < rightActivations.length; k++) {
                const j = rightActivations[k];
                kindNames.add(String(d.kinds[j]));
                const reading = d.activations.get(j);
                if (!reading) opNames.add(NOT_REBUILT_OPS);
                else {
                    for (let o = 0; o < reading.ops.length; o++) {
                        opNames.add(reading.ops[o]);
                    }
                }
            }
            kindNames.forEach((name) => addReads(rowOf(kinds, name), d, reads));
            opNames.forEach((name) => addReads(rowOf(ops, name), d, reads));
            const when =
                d.inResponse === null
                    ? "(not rebuilt)"
                    : d.inResponse
                      ? "in response"
                      : "stack empty";
            addReads(rowOf(response, when), d, reads);
            continue;
        }
        if (d.kinds.some((_, j) => isActivation(j))) {
            addReads(notTotal, d, reads);
            addReads(rowOf(classes, d.decisionClass), d, reads);
        }
    }
    return {
        seeds: picks.seeds,
        unknown,
        whenRight: {
            total: rightTotal,
            kinds: sorted(kinds),
            ops: sorted(ops),
            response: sorted(response),
        },
        whenNot: { total: notTotal, classes: sorted(classes) },
    };
}

function pct(part: number, whole: number): string {
    return whole === 0 ? "-" : `${((100 * part) / whole).toFixed(1)}%`;
}

const NAME_WIDTH = 28;

function header(): string {
    return [
        "".padEnd(NAME_WIDTH),
        "decisions".padStart(9),
        ...PICK_CLASSES.map((c) => c.padStart(10)),
        "tied".padStart(7),
    ].join(" ");
}

function formatRow(row: PickRow): string {
    return [
        row.name.padEnd(NAME_WIDTH),
        String(row.decisions).padStart(9),
        ...PICK_CLASSES.map((c) => pct(row.picked[c], row.reads).padStart(10)),
        pct(row.tied, row.reads).padStart(7),
    ].join(" ");
}

/** The pick table as text: counts and shares only. */
export function formatPlaybookActivatePicks(p: ActivatePicks): string {
    return [
        `the Policy's pick, seeds ${p.seeds.join(", ")} (a share is the mean over the seeds)`,
        ...(p.unknown > 0
            ? [`${p.unknown} picked decision(s) the store does not hold`]
            : []),
        "",
        "when the right move is an activation: what the Policy picks",
        header(),
        formatRow(p.whenRight.total),
        "",
        "per move kind of the right activation",
        ...p.whenRight.kinds.map(formatRow),
        "",
        "in response or not",
        ...p.whenRight.response.map(formatRow),
        "",
        "per Op of the right activation (a decision counts under each)",
        ...p.whenRight.ops.map(formatRow),
        "",
        "when the right move is not an activation and one is a candidate: what the Policy picks",
        header(),
        formatRow(p.whenNot.total),
        "",
        "per Decision Class",
        ...p.whenNot.classes.map(formatRow),
    ].join("\n");
}
