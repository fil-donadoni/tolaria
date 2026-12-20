/**
 * The `## Cards` section of an issue body (issue #4086) — the cards an issue
 * is ABOUT, declared one lockfile name per list item — and the card → open
 * issue index `gaps:sync` adopts from instead of filing a duplicate (issue
 * #4515). Split out of the retired `backlog-triage` (issue #13737): the
 * section outlived the band it was first read for.
 */

import { CARDS_HEADING, declaredSection } from "./declared-section";

/** One inline wrapper a writer may put round a name: `` `X` `` or `**X**`. */
const NAME_WRAPPER = /^(?:`([^`]+)`|\*\*([^*]+)\*\*)$/;

/**
 * Read one body's `## Cards` section (issue #4086) — the cards the issue is
 * ABOUT, declared, one lockfile name per list item. `names` are the items as
 * written (less one `` ` ``/`**` wrapper); `unreadable` the prose lines, which
 * are reported and never read. `null` when the body has no such section —
 * not the same as `None.`, which declares nothing (`names: []`). Fenced code
 * is not markdown here — `declaredSection` owns that, and why.
 *
 * Nothing is resolved here: the contract is per LINE, so a name the lockfile
 * cannot resolve is the caller's to report (`resolveDeclaredCards`).
 */
export function parseCards(
    body: string
): { names: string[]; unreadable: string[] } | null {
    const section = declaredSection(body, CARDS_HEADING);
    if (section === null) return null;
    const names: string[] = [];
    const unreadable: string[] = [];
    for (const { raw, item } of section) {
        if (item === null) {
            unreadable.push(raw);
            continue;
        }
        const t = item.trim();
        const w = NAME_WRAPPER.exec(t);
        names.push((w === null ? t : (w[1] ?? w[2])!).trim());
    }
    return { names, unreadable };
}

/** One `## Cards` line that resolves to no card — printed, never dropped. */
export interface CardsResidue {
    readonly issue: number;
    readonly line: string;
    readonly reason: "no such card" | "unreadable";
}

/**
 * Resolve one body's `## Cards` declaration, per LINE: a declared name is a
 * deliberate statement, so one typo must not silence the other lines — the
 * resolvable ones come back as oracle ids, every other line as residue.
 * The opposite of the title's all-or-nothing contract, and on purpose: a
 * title is read out of a sentence, this section is written to be read.
 */
export function resolveDeclaredCards(
    issue: number,
    body: string,
    byName: (name: string) => string | undefined
): { ids: string[]; residue: CardsResidue[] } {
    const parsed = parseCards(body);
    if (parsed === null) return { ids: [], residue: [] };
    const ids = new Set<string>();
    const residue: CardsResidue[] = parsed.unreadable.map((line) => ({
        issue,
        line,
        reason: "unreadable",
    }));
    for (const name of parsed.names) {
        const id = byName(name);
        if (id === undefined)
            residue.push({ issue, line: name, reason: "no such card" });
        else ids.add(id);
    }
    return { ids: [...ids].sort(), residue };
}

/**
 * Card → the OPEN issue whose `## Cards` section names it (issue #4515), keyed
 * by oracle id, every number ascending (the head is the lowest — the one a
 * fresh claim adopts; a recorded claim keeps its own while it is still listed): the input `gaps:sync`'s filer adopts from instead of filing a
 * duplicate. Several issues naming one card → the lowest number wins, so the
 * answer never depends on the order the tracker listed them in. Residue lines
 * are {@link resolveDeclaredCards}'s to report, not this index's.
 */
export function openCardIssueIndex(
    open: readonly {
        readonly number: number;
        readonly body: string;
        readonly state?: string;
    }[],
    byName: (name: string) => string | undefined
): Map<string, number[]> {
    const index = new Map<string, number[]>();
    for (const issue of open) {
        if (issue.state === "CLOSED") continue;
        for (const id of resolveDeclaredCards(issue.number, issue.body, byName)
            .ids) {
            const held = index.get(id) ?? [];
            held.push(issue.number);
            index.set(
                id,
                held.sort((a, b) => a - b)
            );
        }
    }
    return index;
}
