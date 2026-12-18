// `bun run capability:goals` (ADR 0192 Amendment I): over real lists, how many
// cards of each sit on each side of every goal. The reading owed before a
// family is admitted into the Generated Vector: a goal nearly every card of
// nearly every list enables tells two decks, or two positions, nothing apart.
// A research report: it gates nothing, and names no threshold.
//
// COPIES, NOT DISTINCT CARDS. A `cap` column counts the cards in a zone, so a
// playset weighs four here as it does there. The share is of the main deck,
// lands included, for the same reason.
//
// BOTH SIDES. The side that MEETS a goal is the one that can saturate, and it
// is the payoff on a goal its enabler states (`goalMeetingSide`: any creature
// card is what Animate Dead asks for). So the report reads both, and how many
// lists hold the two together: a goal with one side only is met by nothing in
// that deck.
//
// A LOWER BOUND where a card could not be read: a list names the cards with an
// unread shape or a body no rule reads, and the ones outside the catalogue.

import {
    CAPABILITY_GOALS,
    CAPABILITY_SIDES,
    goalMeetingSide,
    type CapabilitySide,
} from "../../convex/cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../convex/cards/types";
import {
    capabilitiesOf,
    capabilityRuleKey,
    derivedSides,
} from "../../convex/gre/ai/capabilities/derive";
import type { TargetRegistry, TargetRow } from "./targets";
import type { Tier1DeckEntry } from "./tier1-decks";

/** A list as card names with their copies. `id` is `<target>/<slug>`: a slug
 *  alone repeats (a Landstill is in two Targets). */
export interface NamedGoalDeck {
    readonly id: string;
    readonly entries: readonly Tier1DeckEntry[];
}

/** A list as definitions with their copies. `outside` names the cards the
 *  catalogue does not hold: nothing reads them. */
export interface GoalDeck {
    readonly id: string;
    readonly cards: readonly {
        readonly def: ExpandedCardDefinition;
        readonly copies: number;
    }[];
    readonly outside: readonly {
        readonly name: string;
        readonly copies: number;
    }[];
}

/** One list, read: per side of every goal (`capabilityRuleKey`), how many of
 *  its cards sit there. */
export interface DeckGoalReading {
    readonly deck: string;
    /** Cards in the list, copies counted, those outside the catalogue too. */
    readonly size: number;
    readonly counts: ReadonlyMap<string, number>;
    /** Cards that may sit on a side no rule could read, by name. */
    readonly unread: readonly string[];
    readonly outside: readonly string[];
}

/** Every side of every goal, in registry order — the one side a family of
 *  one role has (`oneRole`: the side that meets it). */
export function goalSideKeys(): string[] {
    return CAPABILITY_GOALS.flatMap((goal) =>
        CAPABILITY_SIDES.filter(
            (side) =>
                goal.family.oneRole !== true ||
                side === goalMeetingSide(goal.key)
        ).map((side) => capabilityRuleKey(goal.key, side))
    );
}

/** The definitions of a list, copies summed per card. A double-faced card's
 *  full name falls back to its front face. */
export function resolveGoalDeck(
    deck: NamedGoalDeck,
    lookup: (name: string) => ExpandedCardDefinition | null
): GoalDeck {
    const cards = new Map<
        string,
        { def: ExpandedCardDefinition; copies: number }
    >();
    const outside = new Map<string, number>();
    for (const { name, count } of deck.entries) {
        const def = lookup(name) ?? lookup(name.split(" // ")[0]!);
        if (!def) {
            outside.set(name, (outside.get(name) ?? 0) + count);
            continue;
        }
        const held = cards.get(def.id);
        if (held) held.copies += count;
        else cards.set(def.id, { def, copies: count });
    }
    return {
        id: deck.id,
        cards: [...cards.values()],
        outside: [...outside].map(([name, copies]) => ({ name, copies })),
    };
}

export function readDeckGoals(deck: GoalDeck): DeckGoalReading {
    const counts = new Map(goalSideKeys().map((key) => [key, 0]));
    const unread: string[] = [];
    let size = 0;
    for (const { def, copies } of deck.cards) {
        size += copies;
        const derived = capabilitiesOf(def);
        const sides = derivedSides(derived);
        for (const side of CAPABILITY_SIDES)
            for (const goal of sides[side]) {
                const key = capabilityRuleKey(goal, side);
                counts.set(key, (counts.get(key) ?? 0) + copies);
            }
        if (derived.unread.length > 0 || derived.opaque.length > 0)
            unread.push(def.name);
    }
    for (const { copies } of deck.outside) size += copies;
    return {
        deck: deck.id,
        size,
        counts,
        unread,
        outside: deck.outside.map((card) => card.name),
    };
}

/** One side of one goal over every list read. */
export interface GoalSpread {
    /** Lists holding at least one card on the side. */
    readonly lists: number;
    /** Lists holding a card on each side of the goal. */
    readonly paired: number;
    /** The median share of a list on the side, over every list read. */
    readonly median: number;
    /** The list with the largest share of its cards on the side. */
    readonly widest: { readonly deck: string; readonly share: number };
}

/** How `side` of `goal` spreads over `reads`, which holds at least one. */
export function goalSpread(
    reads: readonly DeckGoalReading[],
    goal: string,
    side: CapabilitySide
): GoalSpread {
    const count = (read: DeckGoalReading, s: CapabilitySide) =>
        read.counts.get(capabilityRuleKey(goal, s)) ?? 0;
    const shares = reads
        .map((read) => ({
            deck: read.deck,
            share: count(read, side) / read.size,
        }))
        .sort((a, b) => a.share - b.share);
    const mid = shares.length / 2;
    return {
        lists: shares.filter((s) => s.share > 0).length,
        paired: reads.filter((read) =>
            CAPABILITY_SIDES.every((s) => count(read, s) > 0)
        ).length,
        median:
            (shares[Math.ceil(mid) - 1]!.share +
                shares[Math.floor(mid)]!.share) /
            2,
        widest: shares[shares.length - 1]!,
    };
}

// ── Lists ──────────────────────────────────────────────────────────────────

/** The deck-list Targets to read: the named ones, else all of them, ranked or
 *  not. A cube, a set or a format is a pool no one plays as a deck. */
export function goalTargets(
    registry: TargetRegistry,
    named: readonly string[]
): TargetRow[] {
    for (const id of named)
        if (!registry.targets.some((t) => t.id === id && isList(t)))
            throw new Error(
                `no deck-list Target \`${id}\` in the Target registry`
            );
    return registry.targets.filter(
        (row) => isList(row) && (named.length === 0 || named.includes(row.id))
    );
}

function isList(row: TargetRow): boolean {
    return row.kind === "deck-list";
}

export function parseCapabilityGoalsArgs(argv: readonly string[]): string[] {
    const targets: string[] = [];
    for (let i = 0; i < argv.length; i += 2) {
        const value = argv[i + 1];
        if (argv[i] !== "--target" || value === undefined)
            throw new Error(
                `unknown argument \`${argv[i]}\` — usage: capability:goals [--target <id>]…`
            );
        targets.push(value);
    }
    return targets;
}

// ── Report ─────────────────────────────────────────────────────────────────

function percent(share: number): string {
    return `${Math.round(share * 100)}%`;
}

/** The report as markdown: how each side spreads over the lists, the count
 *  per list, then what could not be read. */
export function formatGoalReport(reads: readonly DeckGoalReading[]): string {
    const lines = [
        `### Spread over ${reads.length} lists`,
        "",
        "| goal side | lists holding it | lists holding both sides | median share | widest share |",
        "| --- | ---: | ---: | ---: | --- |",
    ];
    for (const goal of CAPABILITY_GOALS)
        for (const side of CAPABILITY_SIDES) {
            const spread = goalSpread(reads, goal.key, side);
            const widest =
                spread.lists === 0
                    ? "—"
                    : `${percent(spread.widest.share)} ${spread.widest.deck}`;
            lines.push(
                `| \`${capabilityRuleKey(goal.key, side)}\` | ${spread.lists} | ${spread.paired} | ${percent(spread.median)} | ${widest} |`
            );
        }
    lines.push(
        "",
        "### Cards per list",
        "",
        `| goal side | ${reads.map((read) => read.deck).join(" | ")} |`,
        `| --- | ${reads.map(() => "---:").join(" | ")} |`,
        `| cards | ${reads.map((read) => read.size).join(" | ")} |`
    );
    for (const key of goalSideKeys())
        lines.push(
            `| \`${key}\` | ${reads.map((read) => read.counts.get(key)).join(" | ")} |`
        );
    lines.push("", "### Not fully read", "");
    for (const read of reads) {
        const names = [
            ...read.unread,
            ...read.outside.map((name) => `${name} (outside the catalogue)`),
        ];
        if (names.length > 0)
            lines.push(`- **${read.deck}**: ${names.join(", ")}`);
    }
    return `${lines.join("\n")}\n`;
}
