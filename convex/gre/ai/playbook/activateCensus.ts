// The census of the store's `activate` decisions (issue #13539): which of the
// Generated Vector's suspected blind spots carry them. Per ability kind and
// per Op of the ability's script, over every activation candidate of every
// `activate` entry (`./activateReading`): the count, the share whose vector
// change is its cost alone (and of those, the share whose probe stopped
// before the effect resolved), the share whose vector equals `pass`'s or
// another candidate's, and the share taken in response.
//
// Aggregates only — never an entry, a card or a position — so its output may
// be quoted (`docs/guides/playbook-repo.md` § What never crosses back). Pure:
// the engine half and the script read it.

import {
    formatPlaybookActivatePicks,
    type ActivatePicks,
} from "./activatePicks";
import type { ActivateReading } from "./activateReading";

/** One kind or Op and the activations it holds. */
export type ActivateCensusRow = {
    name: string;
    /** Activation candidates counted here. */
    count: number;
    /** Of them, the judgement names right. */
    right: number;
    /** Of them, the vector change is the cost alone. */
    costOnly: number;
    /** Of them, the effect is read but changes no more columns than the
     *  cost (`costColumns >= effectColumns`, issue #13922). */
    costHeavy: number;
    /** Of them, no single cost to separate (`repeat-loop`). */
    costUnread: number;
    /** Of them, the probe stopped before the effect resolved. */
    suspended: number;
    /** Of them, the vector equals `pass`'s. */
    sameAsPass: number;
    /** Of them, the vector equals another non-`pass` candidate's. */
    sameAsOther: number;
    /** Of them, taken with the stack non-empty. */
    inResponse: number;
};

export type ActivateCensus = {
    /** `activate` entries read, and how many no longer rebuild. */
    entries: number;
    refused: number;
    /** Activation candidates read, over every row. */
    total: ActivateCensusRow;
    /** Per move kind, most first, then by name. */
    kinds: ActivateCensusRow[];
    /** Per Op of the ability's script, most first, then by name. An
     *  activation is counted once under each of its Ops. */
    ops: ActivateCensusRow[];
};

function emptyRow(name: string): ActivateCensusRow {
    return {
        name,
        count: 0,
        right: 0,
        costOnly: 0,
        costHeavy: 0,
        costUnread: 0,
        suspended: 0,
        sameAsPass: 0,
        sameAsOther: 0,
        inResponse: 0,
    };
}

function add(row: ActivateCensusRow, r: ActivateReading): void {
    row.count++;
    if (r.right) row.right++;
    if (r.costOnly === null) row.costUnread++;
    else if (r.costOnly) row.costOnly++;
    else if (r.costColumns >= r.effectColumns) row.costHeavy++;
    if (r.suspended) row.suspended++;
    if (r.sameAsPass) row.sameAsPass++;
    if (r.sameAsOther) row.sameAsOther++;
    if (r.inResponse) row.inResponse++;
}

function sortedRows(rows: Map<string, ActivateCensusRow>): ActivateCensusRow[] {
    return [...rows.values()].sort(
        (a, b) => b.count - a.count || (a.name < b.name ? -1 : 1)
    );
}

/** The census over the readings of each `activate` entry; a `refused`
 *  entry no longer rebuilds. */
export function playbookActivateCensus(
    perEntry: readonly (readonly ActivateReading[] | { refused: string })[]
): ActivateCensus {
    const total = emptyRow("total");
    const kinds = new Map<string, ActivateCensusRow>();
    const ops = new Map<string, ActivateCensusRow>();
    const rowOf = (map: Map<string, ActivateCensusRow>, name: string) => {
        let row = map.get(name);
        if (!row) {
            row = emptyRow(name);
            map.set(name, row);
        }
        return row;
    };
    let refused = 0;
    for (let i = 0; i < perEntry.length; i++) {
        const readings = perEntry[i];
        if ("refused" in readings) {
            refused++;
            continue;
        }
        for (let j = 0; j < readings.length; j++) {
            const r = readings[j];
            add(total, r);
            add(rowOf(kinds, r.kind), r);
            for (let k = 0; k < r.ops.length; k++) {
                add(rowOf(ops, r.ops[k]), r);
            }
        }
    }
    return {
        entries: perEntry.length,
        refused,
        total,
        kinds: sortedRows(kinds),
        ops: sortedRows(ops),
    };
}

function pct(part: number, whole: number): string {
    return whole === 0 ? "-" : `${((100 * part) / whole).toFixed(1)}%`;
}

function formatRow(row: ActivateCensusRow): string {
    const read = row.count - row.costUnread;
    return [
        row.name.padEnd(28),
        String(row.count).padStart(6),
        String(row.right).padStart(6),
        pct(row.costOnly, read).padStart(9),
        pct(row.costHeavy, read).padStart(9),
        pct(row.suspended, row.count).padStart(9),
        pct(row.sameAsPass, row.count).padStart(9),
        pct(row.sameAsOther, row.count).padStart(9),
        pct(row.inResponse, row.count).padStart(9),
    ].join(" ");
}

/** The census as a table: counts and shares only. The cost-only and
 *  cost≥eff shares are over the activations with a cost to separate. */
export function formatPlaybookActivateCensus(census: ActivateCensus): string {
    const header = [
        "".padEnd(28),
        "count".padStart(6),
        "right".padStart(6),
        "costOnly".padStart(9),
        "cost≥eff".padStart(9),
        "suspended".padStart(9),
        "=pass".padStart(9),
        "=other".padStart(9),
        "response".padStart(9),
    ].join(" ");
    const lines = [
        `activate entries: ${census.entries} (${census.refused} no longer rebuild)`,
        "",
        header,
        formatRow(census.total),
        "",
        "per move kind",
        ...census.kinds.map(formatRow),
        "",
        "per Op of the ability's script (an activation counts under each)",
        ...census.ops.map(formatRow),
    ];
    return lines.join("\n");
}

// The report `bun run playbook:activate-census` prints, built by
// `./activateCensusReport` (issue #13922).

export type ActivateCensusSection = {
    /** `all`, `earlier` or `added`. */
    name: string;
    census: ActivateCensus;
    picks?: ActivatePicks;
};

export type ActivateCensusReport = {
    /** Entries in the store, every class. */
    entries: number;
    /** Verdicts the earlier store holds, when one was given. */
    earlier?: number;
    sections: ActivateCensusSection[];
};

const SECTION_TITLE: Record<string, string> = {
    all: "the whole store",
    earlier: "the decisions whose Verdict the earlier store holds",
    added: "the decisions added since the earlier store",
};

/** The report as text: counts and shares only. */
export function formatActivateCensusReport(
    report: ActivateCensusReport
): string {
    const parts: string[] = [];
    if (report.earlier !== undefined) {
        parts.push(`earlier store: ${report.earlier} Verdicts`);
    }
    for (let i = 0; i < report.sections.length; i++) {
        const s = report.sections[i];
        if (report.sections.length > 1) {
            parts.push(
                "",
                `── ${s.name}: ${SECTION_TITLE[s.name] ?? s.name} ──`,
                ""
            );
        }
        parts.push(formatPlaybookActivateCensus(s.census));
        if (s.picks) parts.push("", formatPlaybookActivatePicks(s.picks));
    }
    return parts.join("\n");
}
