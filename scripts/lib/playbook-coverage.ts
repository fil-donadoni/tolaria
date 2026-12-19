// `bun run playbook:coverage` (issue #13541): the deck coverage census of
// the Playbook's store — how much of the store each deck holds.
//
// WHAT IS COUNTED. A READ decision is an entry from a game that is not of
// the `must` tier: the decisions the Playbook Policy reading reads
// (`tolaria-playbook/experiments/policy`, `Decision.is_read`). Its deck is the
// deciding seat's, as the Synthetic Verdict recorded it (`synthetic.deck`); a
// deck's decided games are the distinct games of its read decisions. A read
// decision whose entry names no deck is counted apart, never guessed.
//
// THE ROWS. Every deck of the playable population, a deck the store never
// names included, with zeros: that row is the gap the census exists to show.
// A retired list (`RETIRED_DECKS`) is listed apart — its games are history,
// never a gap to fill — and so is a deck the store names that neither holds.
//
// THE PRIMER. Only a Deck Primer's header is read — its `deck` and its
// `status` — never its words: the census may be quoted. A Primer covers the
// deck whose id its `deck` names, or the deck `DECK_PRIMER_OF_DECK` maps to
// it; a Primer that covers no deck is named in a footer.

import { DECISION_CLASSES } from "../../convex/gre/ai/verdicts/coverage";
import type { PlaybookEntry } from "../../convex/gre/ai/playbook/types";
import { parseGuidanceFile } from "./playbook-synthetic";

/** The fields of an entry the census reads. */
export type CoverageEntry = Pick<
    PlaybookEntry,
    "decisionClass" | "source" | "game"
> & { synthetic?: { deck?: string; plan?: string } };

/** A deck as the census lists it. */
export type CoverageDeck = { id: string; plan: string };

/** A Deck Primer's header, as far as the census reads it. */
export type DeckPrimer = { deck: string; status: string };

/** The Deck Primers whose `deck` is not the deck id they were written for,
 *  by deck id. `mono-green-amulet-titan`: the Primer of the Amulet vertical
 *  round (issue #12192), which names the deck in its own text. */
export const DECK_PRIMER_OF_DECK: Readonly<Record<string, string>> = {
    "mono-green-amulet-titan": "amulet-titan",
};

/** One deck's row. */
export type DeckCoverageRow = {
    deck: string;
    plan: string;
    /** Distinct games of the deck's read decisions. */
    games: number;
    decisions: number;
    /** Read decisions by Decision Class; a class with none is absent. */
    byClass: Record<string, number>;
    /** The status of the deck's Primer, `null` with none. */
    primer: string | null;
    /** Under the `--min-games` floor (a population deck only). */
    short: boolean;
};

export type PlaybookCoverage = {
    population: DeckCoverageRow[];
    retired: DeckCoverageRow[];
    /** Decks the store names that neither the population nor the retired
     *  lists hold. */
    outside: DeckCoverageRow[];
    /** The Decision Classes the store's read decisions hold, census order. */
    classes: string[];
    minGames: number | null;
    /** Read decisions, and the distinct games behind them. */
    read: number;
    games: number;
    /** Read decisions whose entry names no deck. */
    unnamed: number;
    /** `false`: no Primer directory was read. */
    primersRead: boolean;
    strayPrimers: DeckPrimer[];
};

/** Every class a census prints, in order: the Decision Classes, then the
 *  two an entry carries when it teaches none or several. */
const CLASS_ORDER: readonly string[] = [
    ...DECISION_CLASSES,
    "mixed",
    "unclassified",
];

/** The thresholds the aggregate line always counts the population under. */
export const COVERAGE_THRESHOLDS: readonly number[] = [5, 10, 15];

/** Code-unit order: the same on every machine, whatever its locale. */
function byId(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** `true` for an entry the Policy reading reads. */
function isRead(e: CoverageEntry): boolean {
    return e.game !== null && e.source.kind !== "must-tier";
}

/** The census of `entries` over the population and the retired lists. */
export function playbookCoverageOf(
    entries: readonly CoverageEntry[],
    options: {
        population: readonly CoverageDeck[];
        retired: readonly CoverageDeck[];
        /** `null`: the Primer directory was not read. */
        primers: readonly DeckPrimer[] | null;
        minGames?: number | null;
    }
): PlaybookCoverage {
    const minGames = options.minGames ?? null;
    const tally = new Map<
        string,
        {
            /** The plans its entries name: every one, so the row's label
             *  never depends on the entries' order. */
            plans: Set<string>;
            games: Set<string>;
            byClass: Map<string, number>;
        }
    >();
    const allGames = new Set<string>();
    let read = 0;
    let unnamed = 0;
    for (const e of entries) {
        if (!isRead(e) || e.game === null) continue;
        read++;
        allGames.add(e.game.gameId);
        const deck = e.synthetic?.deck;
        if (!deck) {
            unnamed++;
            continue;
        }
        let t = tally.get(deck);
        if (!t) {
            t = {
                plans: new Set(),
                games: new Set(),
                byClass: new Map(),
            };
            tally.set(deck, t);
        }
        if (e.synthetic?.plan) t.plans.add(e.synthetic.plan);
        t.games.add(e.game.gameId);
        t.byClass.set(
            e.decisionClass,
            (t.byClass.get(e.decisionClass) ?? 0) + 1
        );
    }

    const primers = options.primers ?? [];
    const usedPrimers = new Set<DeckPrimer>();
    const primerOf = (deckId: string): string | null => {
        const alias = DECK_PRIMER_OF_DECK[deckId];
        const p = primers.find((x) => x.deck === deckId || x.deck === alias);
        if (!p) return null;
        usedPrimers.add(p);
        return p.status;
    };
    const rowOf = (
        deck: string,
        plan: string,
        floored: boolean
    ): DeckCoverageRow => {
        const t = tally.get(deck);
        const byClass: Record<string, number> = {};
        let decisions = 0;
        for (const cls of [...(t?.byClass.keys() ?? [])].sort(byId)) {
            const count = t?.byClass.get(cls) ?? 0;
            byClass[cls] = count;
            decisions += count;
        }
        const games = t?.games.size ?? 0;
        return {
            deck,
            plan,
            games,
            decisions,
            byClass,
            primer: primerOf(deck),
            short: floored && minGames !== null && games < minGames,
        };
    };
    const order = (a: DeckCoverageRow, b: DeckCoverageRow) =>
        a.games - b.games || byId(a.deck, b.deck);

    const known = new Set<string>();
    const population = options.population.map((d) => {
        known.add(d.id);
        return rowOf(d.id, d.plan, true);
    });
    const retired = options.retired
        .filter((d) => !known.has(d.id))
        .map((d) => {
            known.add(d.id);
            return rowOf(d.id, d.plan, false);
        });
    const outside = [...tally.keys()]
        .filter((id) => !known.has(id))
        .map((id) =>
            rowOf(
                id,
                [...(tally.get(id)?.plans ?? [])].sort(byId).join("/") || "?",
                false
            )
        );

    const held = new Set(
        [...tally.values()].flatMap((t) => [...t.byClass.keys()])
    );
    const classes = [
        ...CLASS_ORDER.filter((c) => held.has(c)),
        ...[...held].filter((c) => !CLASS_ORDER.includes(c)).sort(byId),
    ];
    return {
        population: population.sort(order),
        retired: retired.sort(order),
        outside: outside.sort(order),
        classes,
        minGames,
        read,
        games: allGames.size,
        unnamed,
        primersRead: options.primers !== null,
        strayPrimers: primers
            .filter((p) => !usedPrimers.has(p))
            .sort((a, b) => byId(a.deck, b.deck)),
    };
}

/** A Deck Primer file's `deck` and `status`, or `null` for a file with no
 *  header naming a deck. */
export function deckPrimerOf(text: string): DeckPrimer | null {
    const { header } = parseGuidanceFile(text);
    if (!header.deck) return null;
    return { deck: header.deck, status: header.status || "none" };
}

/** The short column label of a Decision Class. */
const CLASS_LABEL: Readonly<Record<string, string>> = {
    "land-drop": "land",
    cast: "cast",
    activate: "act",
    "declare-attackers": "atk",
    "declare-blockers": "blk",
    targeting: "tgt",
    "resolution-choice": "res",
    "optional-payment": "pay",
    mulligan: "mull",
    protocol: "prot",
    pass: "pass",
    mixed: "mix",
    unclassified: "uncl",
};

function table(
    rows: readonly DeckCoverageRow[],
    c: PlaybookCoverage
): string[] {
    const head = [
        "",
        "deck",
        "plan",
        "games",
        "read",
        ...c.classes.map((k) => CLASS_LABEL[k] ?? k),
        "primer",
    ];
    const body = rows.map((r) => [
        r.short ? "*" : "",
        r.deck,
        r.plan,
        String(r.games),
        String(r.decisions),
        ...c.classes.map((k) => String(r.byClass[k] ?? 0)),
        c.primersRead ? (r.primer ?? "-") : "?",
    ]);
    const all = [head, ...body];
    const width = head.map((_, i) =>
        Math.max(...all.map((row) => row[i].length))
    );
    const numeric = (i: number) => i >= 3 && i < head.length - 1;
    return all.map((row) =>
        row
            .map((cell, i) =>
                numeric(i) ? cell.padStart(width[i]) : cell.padEnd(width[i])
            )
            .join("  ")
            .trimEnd()
    );
}

/** The census as text: counts, ids and statuses only — never an entry. */
export function formatPlaybookCoverage(c: PlaybookCoverage): string {
    const decks = c.population.length;
    const named = c.population.filter((r) => r.decisions > 0).length;
    const thresholds = [
        ...new Set([
            ...COVERAGE_THRESHOLDS,
            ...(c.minGames !== null ? [c.minGames] : []),
        ]),
    ].sort((a, b) => a - b);
    const legend = c.classes
        .map((k) => `${CLASS_LABEL[k] ?? k} = ${k}`)
        .join(", ");
    const out = [
        `playbook:coverage — ${c.read} read decisions from ${c.games} games; population ${decks} decks, ${named} named by the store, ${decks - named} never`,
        ...thresholds.map(
            (k) =>
                `  under ${k} decided games: ${c.population.filter((r) => r.games < k).length} decks`
        ),
        ...(c.unnamed > 0
            ? [`  read decisions naming no deck: ${c.unnamed}`]
            : []),
        "",
        ...table(c.population, c),
    ];
    if (c.minGames !== null) {
        out.push(`* under --min-games ${c.minGames}`);
    }
    if (c.retired.length > 0) {
        out.push(
            "",
            "retired — never played again, never a gap:",
            ...table(c.retired, c)
        );
    }
    if (c.outside.length > 0) {
        out.push(
            "",
            "named by the store, in neither the population nor the retired lists:",
            ...table(c.outside, c)
        );
    }
    out.push("", `classes: ${legend || "none"}`);
    if (!c.primersRead) {
        out.push("primer: ? — no Deck Primer directory read (--primers <dir>)");
    } else if (c.strayPrimers.length > 0) {
        out.push(
            `Deck Primers covering no deck: ${c.strayPrimers.map((p) => `${p.deck} (${p.status})`).join(", ")}`
        );
    }
    return out.join("\n");
}

/** `--store <entries.jsonl> [--min-games K] [--primers <dir>]`. */
export function parsePlaybookCoverageArgs(argv: readonly string[]): {
    store: string;
    minGames: number | null;
    primers: string | null;
} {
    let store: string | null = null;
    let minGames: number | null = null;
    let primers: string | null = null;
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (
            flag !== "--store" &&
            flag !== "--min-games" &&
            flag !== "--primers"
        ) {
            throw new Error(`unknown argument ${flag}`);
        }
        if (value === undefined || value.startsWith("--")) {
            throw new Error(`${flag} needs a value`);
        }
        if (flag === "--store") store = value;
        else if (flag === "--primers") primers = value;
        else {
            const k = Number(value);
            if (!Number.isInteger(k) || k < 1) {
                throw new Error(
                    `--min-games needs a whole number ≥ 1, got ${value}`
                );
            }
            minGames = k;
        }
        i++;
    }
    if (store === null) throw new Error("--store <entries.jsonl> is required");
    return { store, minGames, primers };
}
