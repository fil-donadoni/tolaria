// The report `bun run playbook:activate-census` prints (issues #13539,
// #13922): the census of the store's `activate` decisions, and, given the
// private experiment's picks file, what the Policy picks instead, both ways
// (`./activatePicks`). Given an earlier store, the same report three times:
// the whole store, the decisions whose Verdict the earlier store holds, and
// the ones added since.
//
// Each `activate` entry is rebuilt once (`./activateReading`), so this file
// reaches the engine: kept out of any barrel a leaf evaluation imports. The
// output holds counts and shares only; its types and text are
// `./activateCensus`'s, which the script reads without the engine.

import {
    playbookActivateCensus,
    type ActivateCensusReport,
    type ActivateCensusSection,
} from "./activateCensus";
import {
    playbookActivatePicks,
    type PickDecision,
    type PolicyPicks,
} from "./activatePicks";
import { activateReadingsOf, type ActivateReading } from "./activateReading";
import type { PlaybookEntry } from "./types";

type Read = {
    entry: PlaybookEntry;
    /** The activation readings, or why the position no longer rebuilds;
     *  null for an entry of another class (never rebuilt). */
    readings: ActivateReading[] | { refused: string } | null;
};

function moveKindOf(key: string): string {
    return String((JSON.parse(key) as { kind?: unknown }).kind);
}

function pickDecisionOf(r: Read): PickDecision {
    const rebuilt = Array.isArray(r.readings) ? r.readings : null;
    return {
        id: r.entry.id,
        decisionClass: r.entry.decisionClass,
        kinds: r.entry.candidates.map((c) => moveKindOf(c.key)),
        rightIndexes: r.entry.rightIndexes,
        inResponse:
            rebuilt && rebuilt.length > 0 ? rebuilt[0].inResponse : null,
        activations: new Map(
            (rebuilt ?? []).map((a) => [a.index, { kind: a.kind, ops: a.ops }])
        ),
    };
}

/** One section of the report. `whole`: the section holds every entry, so
 *  a pick naming none of them is counted as unknown (a picks file over
 *  another store); a split section reads only its own decisions' picks. */
function sectionOf(
    name: string,
    reads: readonly Read[],
    picks: PolicyPicks | undefined,
    whole: boolean
): ActivateCensusSection {
    const census = playbookActivateCensus(
        reads.flatMap((r) => (r.readings === null ? [] : [r.readings]))
    );
    if (picks === undefined) return { name, census };
    const ids = new Set(reads.map((r) => r.entry.id));
    return {
        name,
        census,
        picks: playbookActivatePicks(reads.map(pickDecisionOf), {
            seeds: picks.seeds,
            picks: whole
                ? picks.picks
                : picks.picks.filter((p) => ids.has(p.entryId)),
        }),
    };
}

/** The report over `entries`; `earlier` = the Verdict ids of an earlier
 *  store, to split the decisions it held from the ones added since. */
export function activateCensusReport(
    entries: readonly PlaybookEntry[],
    opts: { picks?: PolicyPicks; earlier?: ReadonlySet<string> } = {}
): ActivateCensusReport {
    const reads: Read[] = entries.map((entry) => {
        if (entry.decisionClass !== "activate")
            return { entry, readings: null };
        try {
            return { entry, readings: activateReadingsOf(entry) };
        } catch (error) {
            return {
                entry,
                readings: {
                    refused:
                        error instanceof Error ? error.message : String(error),
                },
            };
        }
    });
    const sections = [sectionOf("all", reads, opts.picks, true)];
    const earlier = opts.earlier;
    if (earlier !== undefined) {
        const held = (r: Read) => earlier.has(r.entry.verdictId);
        sections.push(
            sectionOf("earlier", reads.filter(held), opts.picks, false),
            sectionOf(
                "added",
                reads.filter((r) => !held(r)),
                opts.picks,
                false
            )
        );
    }
    return {
        entries: entries.length,
        ...(earlier === undefined ? {} : { earlier: earlier.size }),
        sections,
    };
}
