// The census of the Playbook's holes (ADR 0187 Amendment III point 4, issue
// #12049): how many questions were refused, per move kind the store holds no
// entry of, so that each hole becomes entries.
//
// A question is REFUSED when none of its candidates' move kinds is one the
// store's entries offered (`playbookUncoveredKinds`, the contract's kinds
// gate). It is counted once under each of its kinds. Two sources:
//
//   - the `must` tier: every `must` entry's real root, asked of the store as
//     the search would ask it (`convex/gre/ai/blade/playbookHoles.ts`);
//   - recorded decisions: root decision records (`RootDecisionRecord`, one
//     JSON object per line) whose Playbook reading names `uncovered`.
//
// The owner's rule: these cases must grow rare — the Playbook is meant to
// cover whatever a game can ask. Pure: the blade half and the script read it.

import { playbookUncoveredKinds } from "./contract";

/** One `must` entry's root question: its label and its candidates' kinds. */
export type PlaybookMustQuestion = { label: string; kinds: readonly string[] };

/** One missing kind and how many questions it refused. */
export type PlaybookHoleRow = {
    kind: string;
    /** `must` entries whose root question was refused at this kind. */
    must: number;
    /** Recorded decisions whose question was refused at this kind. */
    recorded: number;
    /** The `must` labels refused, in registry order. */
    mustLabels: string[];
};

export type PlaybookHoleCensus = {
    /** The move kinds the store's entries offered, sorted. */
    storeKinds: string[];
    /** `must` root questions asked, and how many were refused. */
    mustAsked: number;
    mustRefused: number;
    /** Recorded decisions read, and how many were refused. */
    recordedRead: number;
    recordedRefused: number;
    /** Every missing kind, most refusals first, then by name. */
    rows: PlaybookHoleRow[];
};

/** The census over a store's kinds, the `must` tier's root questions and
 *  the recorded decisions' Playbook readings. */
export function playbookHoleCensus(input: {
    storeKinds: ReadonlySet<string>;
    must: readonly PlaybookMustQuestion[];
    recorded: readonly { uncovered?: readonly string[] }[];
}): PlaybookHoleCensus {
    const rows = new Map<string, PlaybookHoleRow>();
    const row = (kind: string): PlaybookHoleRow => {
        let r = rows.get(kind);
        if (!r) {
            r = { kind, must: 0, recorded: 0, mustLabels: [] };
            rows.set(kind, r);
        }
        return r;
    };
    let mustRefused = 0;
    for (let i = 0; i < input.must.length; i++) {
        const { label, kinds } = input.must[i];
        const uncovered = playbookUncoveredKinds(kinds, input.storeKinds);
        if (uncovered === null) continue;
        mustRefused++;
        for (let j = 0; j < uncovered.length; j++) {
            const r = row(uncovered[j]);
            r.must++;
            r.mustLabels.push(label);
        }
    }
    let recordedRefused = 0;
    for (let i = 0; i < input.recorded.length; i++) {
        const uncovered = input.recorded[i].uncovered;
        if (!uncovered) continue;
        recordedRefused++;
        for (let j = 0; j < uncovered.length; j++) row(uncovered[j]).recorded++;
    }
    return {
        storeKinds: [...input.storeKinds].sort(),
        mustAsked: input.must.length,
        mustRefused,
        recordedRead: input.recorded.length,
        recordedRefused,
        rows: [...rows.values()].sort(
            (a, b) =>
                b.must + b.recorded - (a.must + a.recorded) ||
                (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)
        ),
    };
}

/** The Playbook readings of root decision records given as JSON Lines: the
 *  `playbook` field of each line that carries one. A line that is not JSON
 *  throws naming its file and line — a census that skips what it cannot
 *  read always looks complete. */
export function playbookReadingsOfRecordLines(
    name: string,
    text: string
): { uncovered?: string[] }[] {
    const out: { uncovered?: string[] }[] = [];
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === "") continue;
        let value: unknown;
        try {
            value = JSON.parse(line);
        } catch {
            throw new Error(`${name}:${i + 1}: not JSON`);
        }
        const playbook = (value as { playbook?: unknown } | null)?.playbook;
        if (typeof playbook !== "object" || playbook === null) continue;
        const uncovered = (playbook as { uncovered?: unknown }).uncovered;
        out.push(
            Array.isArray(uncovered) &&
                uncovered.every((k) => typeof k === "string")
                ? { uncovered: uncovered as string[] }
                : {}
        );
    }
    return out;
}

/** The census as the report prints it. */
export function formatPlaybookHoleCensus(census: PlaybookHoleCensus): string {
    const lines = [
        `Playbook holes (ADR 0187 Amendment III point 4, issue #12049)`,
        `store kinds: ${census.storeKinds.join(", ") || "(none)"}`,
        `must tier: ${census.mustRefused} of ${census.mustAsked} root questions refused`,
        `recorded decisions: ${census.recordedRefused} of ${census.recordedRead} consulted decisions refused`,
        "",
    ];
    if (census.rows.length === 0) {
        lines.push("no hole: every question was at a kind the store holds");
        return `${lines.join("\n")}\n`;
    }
    const width = Math.max(4, ...census.rows.map((r) => r.kind.length));
    lines.push(`${"kind".padEnd(width)}  must  recorded`);
    for (let i = 0; i < census.rows.length; i++) {
        const r = census.rows[i];
        lines.push(
            `${r.kind.padEnd(width)}  ${String(r.must).padStart(4)}  ${String(r.recorded).padStart(8)}`
        );
    }
    for (let i = 0; i < census.rows.length; i++) {
        const r = census.rows[i];
        if (r.mustLabels.length === 0) continue;
        lines.push("", `${r.kind} — must entries refused:`);
        for (let j = 0; j < r.mustLabels.length; j++)
            lines.push(`  - ${r.mustLabels[j]}`);
    }
    return `${lines.join("\n")}\n`;
}
