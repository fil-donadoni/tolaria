// `bun run playbook:suspects` (issue #13797): the Suspect Verdicts of a
// Playbook store (`GLOSSARY.md` § Suspect Verdict), found without asking any
// model. Only a suspect is ever re-judged — never the whole store.
//
// TWO SIGNALS, both read off the store alone:
//
//   - THE NEIGHBOUR TEST. Every Synthetic Verdict X is asked its own
//     question — X's position, X's candidates — against the whole store with
//     X's UNIT left out (`playbookEntryUnit`: its game, so a decision a turn
//     away never answers for it), by the contract's reference answer
//     (`playbookLeaveOutAnswer`, the same leave-one-out the store's curve is
//     fitted by). A proposal that is not one of X's right moves makes X a
//     suspect, ranked by that proposal's confidence. The kinds of source
//     behind the contrary proposal are recorded: a player's Verdict or a
//     `must`-tier entry against a Synthetic Verdict weighs more than another
//     Synthetic Verdict.
//   - TWO JUDGES DISAGREE. Where one position (`<gameId>#<seq>`) already
//     holds entries of two synthetic sources with no right move in common —
//     moves compared by candidate key — each of them is a suspect, with no
//     confidence. No second source is ever made to find them.
//
// THE BLIND SPOT. An entry the rest of the store proposes nothing for (no
// other unit, or none offered a move of its kinds) is never a suspect of the
// neighbour test: it is counted apart, per Decision Class, as the share of
// the store the signal cannot see.
//
// PRIVATE OUTPUT. The suspects file names entries and positions: it goes to
// a run directory outside the checkout, and the re-judge slice reads it. The
// report prints counts only, so it may be quoted.

import {
    DEFAULT_PLAYBOOK_NEIGHBOURS,
    playbookEntryUnit,
    playbookJsonLines,
    playbookLeaveOutAnswer,
} from "../../convex/gre/ai/playbook/contract";
import type {
    PlaybookEntry,
    PlaybookSourceKind,
} from "../../convex/gre/ai/playbook/types";

/** The suspects file's line layout. A reader refuses any other. */
export const PLAYBOOK_SUSPECTS_SCHEMA = 1;

/** An entry as the store file holds it: a Synthetic Verdict also carries its
 *  deck and plan (`synthetic`). */
export type SuspectStoreEntry = PlaybookEntry & {
    synthetic?: { deck?: string; plan?: string };
};

/** What made an entry a suspect. */
export type SuspectSignal = "neighbours" | "judges";

/** One line of the suspects file — the re-judge slice's input. */
export type PlaybookSuspect = {
    schema: typeof PLAYBOOK_SUSPECTS_SCHEMA;
    entryId: string;
    /** `<gameId>#<seq>`, or the entry's Verdict id when no game names it. */
    positionId: string;
    decisionClass: string;
    deck: string | null;
    plan: string | null;
    /** The entry's source id (model, effort, prompt version). */
    sourceId: string;
    signals: SuspectSignal[];
    /** The neighbours' contrary proposal: a candidate of the entry, by index
     *  and key; `null` when only the judges disagree. */
    contrary: { index: number; key: string } | null;
    /** The contrary proposal's confidence (contract point 5); `null` when
     *  only the judges disagree. */
    confidence: number | null;
    /** The source kinds supporting the contrary proposal, sorted, distinct. */
    contrarySourceKinds: PlaybookSourceKind[];
    /** The other synthetic sources at this position with no right move in
     *  common with this entry, sorted. */
    disagreeingSources: string[];
};

/** One row of a breakdown: Synthetic Verdicts, suspects, and those the
 *  neighbour test could not read. */
export type SuspectRow = {
    key: string;
    entries: number;
    suspects: number;
    blind: number;
};

/** The upper bounds of the confidence buckets the report prints. */
export const SUSPECT_CONFIDENCE_BOUNDS = [0.25, 0.5, 1, 2] as const;

/** Every suspect of a store, and what the report prints. */
export type PlaybookSuspectCensus = {
    k: number;
    /** The store's entries, every source. */
    store: number;
    /** Its Synthetic Verdicts — the entries asked. */
    synthetic: number;
    /** Most confident first; the judges' suspects (no confidence) last. */
    suspects: PlaybookSuspect[];
    /** Synthetic Verdicts the neighbour test had no proposal for. */
    blind: number;
    /** Suspects of the neighbour test, of the judges. An entry may be both. */
    neighbours: number;
    judges: number;
    byClass: SuspectRow[];
    byDeck: SuspectRow[];
    /** Neighbour suspects per kind of source among the contrary support. */
    contraryKinds: { kind: PlaybookSourceKind; suspects: number }[];
    /** Neighbour suspects per confidence bucket: below each bound of
     *  `SUSPECT_CONFIDENCE_BOUNDS`, then at or above the last. */
    confidence: number[];
};

/** The position an entry judges: its game and decision index, or — when no
 *  game names it — its own Verdict id, a position no other source shares. */
export function suspectPositionId(
    entry: Pick<PlaybookEntry, "game" | "verdictId">
): string {
    const game = entry.game;
    if (game && game.gameId.length > 0 && game.seq !== undefined) {
        return `${game.gameId}#${game.seq}`;
    }
    return entry.verdictId;
}

/** The candidate keys an entry holds right. */
function rightKeys(entry: PlaybookEntry): Set<string> {
    return new Set(entry.rightIndexes.map((i) => entry.candidates[i].key));
}

/** Every Synthetic Verdict of `entries` whose own unit left out the rest of
 *  the store contradicts at `k`, and every pair of synthetic judges at one
 *  position with no right move in common. */
export function playbookSuspectsOf(
    entries: readonly SuspectStoreEntry[],
    k: number = DEFAULT_PLAYBOOK_NEIGHBOURS
): PlaybookSuspectCensus {
    const units = entries.map(playbookEntryUnit);
    const asked = entries.filter((e) => e.source.kind === "synthetic");

    // Two judges: the synthetic entries of each position, by source.
    const atPosition = new Map<string, SuspectStoreEntry[]>();
    for (const e of asked) {
        const at = suspectPositionId(e);
        const list = atPosition.get(at);
        if (list) list.push(e);
        else atPosition.set(at, [e]);
    }

    const suspects: PlaybookSuspect[] = [];
    const classRows = new Map<string, SuspectRow>();
    const deckRows = new Map<string, SuspectRow>();
    const kindCounts = new Map<PlaybookSourceKind, number>();
    const buckets = SUSPECT_CONFIDENCE_BOUNDS.map(() => 0).concat(0);
    let blind = 0;
    let neighbours = 0;
    let judges = 0;
    const row = (rows: Map<string, SuspectRow>, key: string): SuspectRow => {
        let r = rows.get(key);
        if (!r) {
            r = { key, entries: 0, suspects: 0, blind: 0 };
            rows.set(key, r);
        }
        return r;
    };

    for (const entry of asked) {
        const deck = entry.synthetic?.deck ?? null;
        const rows = [
            row(classRows, entry.decisionClass),
            row(deckRows, deck ?? "(no deck)"),
        ];
        for (const r of rows) r.entries++;

        const answer = playbookLeaveOutAnswer(entry, entries, k, units);
        const proposal = answer.proposal;
        if (proposal === null) {
            blind++;
            for (const r of rows) r.blind++;
        }
        const contradicted =
            proposal !== null && !entry.rightIndexes.includes(proposal);

        const right = rightKeys(entry);
        const disagreeing = new Set<string>();
        for (const other of atPosition.get(suspectPositionId(entry)) ?? []) {
            if (other.source.id === entry.source.id) continue;
            const shared = [...rightKeys(other)].some((key) => right.has(key));
            if (!shared) disagreeing.add(other.source.id);
        }

        const signals: SuspectSignal[] = [];
        if (contradicted) signals.push("neighbours");
        if (disagreeing.size > 0) signals.push("judges");
        if (signals.length === 0) continue;
        for (const r of rows) r.suspects++;

        let contrary: PlaybookSuspect["contrary"] = null;
        let confidence: number | null = null;
        let contraryKinds: PlaybookSourceKind[] = [];
        if (contradicted) {
            neighbours++;
            contrary = { index: proposal, key: entry.candidates[proposal].key };
            confidence = answer.confidence;
            contraryKinds = [
                ...new Set(
                    answer.candidates[proposal].support.map(
                        (s) => s.source.kind
                    )
                ),
            ].sort();
            for (const kind of contraryKinds) {
                kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
            }
            const c = confidence ?? 0;
            const at = SUSPECT_CONFIDENCE_BOUNDS.findIndex((b) => c < b);
            buckets[at < 0 ? SUSPECT_CONFIDENCE_BOUNDS.length : at]++;
        }
        if (disagreeing.size > 0) judges++;

        suspects.push({
            schema: PLAYBOOK_SUSPECTS_SCHEMA,
            entryId: entry.id,
            positionId: suspectPositionId(entry),
            decisionClass: entry.decisionClass,
            deck,
            plan: entry.synthetic?.plan ?? null,
            sourceId: entry.source.id,
            signals,
            contrary,
            confidence,
            contrarySourceKinds: contraryKinds,
            disagreeingSources: [...disagreeing].sort(),
        });
    }

    suspects.sort(
        (a, b) =>
            (b.confidence ?? -1) - (a.confidence ?? -1) ||
            (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0)
    );
    const sorted = (rows: Map<string, SuspectRow>) =>
        [...rows.values()].sort((a, b) =>
            a.key < b.key ? -1 : a.key > b.key ? 1 : 0
        );
    return {
        k,
        store: entries.length,
        synthetic: asked.length,
        suspects,
        blind,
        neighbours,
        judges,
        byClass: sorted(classRows),
        byDeck: sorted(deckRows),
        contraryKinds: [...kindCounts.entries()]
            .map(([kind, n]) => ({ kind, suspects: n }))
            .sort((a, b) => (a.kind < b.kind ? -1 : 1)),
        confidence: buckets,
    };
}

/** The suspects file: one canonical JSON line per suspect, in the census's
 *  order (most confident first). */
export function playbookSuspectsText(census: PlaybookSuspectCensus): string {
    return playbookJsonLines(census.suspects);
}

function table(title: string, rows: readonly SuspectRow[]): string[] {
    const width = Math.max(title.length, ...rows.map((r) => r.key.length));
    const out = [
        `${title.padEnd(width)}  entries  suspects  blind`,
        ...rows.map(
            (r) =>
                `${r.key.padEnd(width)}  ${String(r.entries).padStart(7)}  ${String(r.suspects).padStart(8)}  ${String(r.blind).padStart(5)}`
        ),
    ];
    return out;
}

/** The report: counts only — never an entry or a position. */
export function formatPlaybookSuspects(census: PlaybookSuspectCensus): string {
    const lines: string[] = [];
    lines.push(
        `store: ${census.store} entries, ${census.synthetic} Synthetic Verdicts asked at k = ${census.k}`
    );
    lines.push(
        `suspects: ${census.suspects.length} (neighbours ${census.neighbours}, two judges ${census.judges})`
    );
    lines.push(
        `blind spot: ${census.blind} Synthetic Verdicts had no proposal at all`
    );
    lines.push("");
    lines.push("per Decision Class");
    lines.push(...table("class", census.byClass));
    lines.push("");
    lines.push("per deck");
    lines.push(...table("deck", census.byDeck));
    lines.push("");
    lines.push("contrary support, neighbour suspects per source kind");
    if (census.contraryKinds.length === 0) lines.push("  (none)");
    for (const { kind, suspects } of census.contraryKinds) {
        lines.push(`  ${kind}: ${suspects}`);
    }
    lines.push("");
    lines.push("confidence of the contrary proposal, neighbour suspects");
    const bounds = SUSPECT_CONFIDENCE_BOUNDS;
    for (let i = 0; i <= bounds.length; i++) {
        const label =
            i === bounds.length
                ? `>= ${bounds[i - 1]}`
                : i === 0
                  ? `< ${bounds[0]}`
                  : `${bounds[i - 1]} – ${bounds[i]}`;
        lines.push(`  ${label.padEnd(10)} ${census.confidence[i]}`);
    }
    return lines.join("\n");
}

/** `--store a,b --out <file> [--k N]`, or why not. */
export function parsePlaybookSuspectsArgs(argv: readonly string[]): {
    store: string[];
    out: string;
    k: number;
} {
    const store: string[] = [];
    let out: string | null = null;
    let k = DEFAULT_PLAYBOOK_NEIGHBOURS;
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (flag !== "--store" && flag !== "--out" && flag !== "--k") {
            throw new Error(`unknown argument ${flag}`);
        }
        if (value === undefined || value.startsWith("--")) {
            throw new Error(`${flag} needs a value`);
        }
        if (flag === "--store") store.push(...value.split(",").filter(Boolean));
        else if (flag === "--out") out = value;
        else {
            k = Number(value);
            if (!Number.isInteger(k) || k < 1) {
                throw new Error(`--k must be a positive integer, got ${value}`);
            }
        }
        i++;
    }
    if (store.length === 0) {
        throw new Error("--store <entries.jsonl>[,…] is required");
    }
    if (out === null) {
        throw new Error("--out <suspects.jsonl> is required");
    }
    return { store, out, k };
}
