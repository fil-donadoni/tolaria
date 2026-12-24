// `bun run capability:coverage` (ADR 0192, Decision 9): over the decks of the
// ranked Targets, every requirement no card of the deck meets, each with
// the cause that leaves it uncovered. A research report: it gates nothing.
//
// WHAT A REQUIREMENT IS. Two readers name what a card asks of its deck-mates,
// and both are read whole:
//
//   * the Capability derivator (`convex/gre/ai/capabilities/derive.ts`) — a
//     Capability the card NEEDS (on the side its family is stated on), met when
//     another card of the deck sits on the other side of it. Every rule is read, admitted or not: the report is how a
//     row earns its admission;
//   * the Deck Needs census (`requirementShapes`, `generatedVector/
//     deckNeeds.ts`) — the requirement shapes the vector reads beside the
//     Capabilities ("cast only if you control…", "if you control three or
//     more…", a board-conditional mana ability) and the ones it cannot read
//     (a closure predicate, a count of another zone).
//
// THE CAUSE. Exactly one per uncovered requirement (`UNCOVERED_CAUSES`):
//
//   * `missing-row` — the card plainly needs something (a Deck Needs shape
//     that IS read) that no Capability Registry row names, so no card can be
//     said to meet it;
//   * `unmigrated-trigger` — a card of the deck carries a hand-written
//     trigger with no Trigger Head (and no declared `headless` escape) where
//     a rule looked for the meeting card, or for the requirement itself;
//   * `unread-shape` — something else could not be read where it matters: a
//     rule's unread shape on the meeting side, a body no rule reads (an
//     imperative closure with no script), a card outside the catalogue, or a
//     Deck Needs shape behind a closure;
//   * `uncovered` — every card of the deck was read, and none meets it.
//
// The trigger cause outranks the other unread one: a head is the one fix the
// migration of ADR 0182 already owes, so it is named first. Each requirement
// carries its evidence — the cards and sites behind the cause — so a reader
// sees why, not only how many.
//
// A DECK by Target kind: a `deck-list` Target holds decks, each read on its
// main deck (the list a game is played from); a `name-list` Target (a cube)
// has no fixed deck, so its pool is read as one — a requirement the pool
// cannot supply is uncovered in every deck drafted from it.
//
// WHICH TARGETS. Read from the registry (`data/targets.json`), never from a
// list here: every deck Target (ADR 0143 Amendment XIV left only one ranked
// Target, a set), or — narrowed by `--max-priority` to the ranked ones — or the
// ones `--target` names.

import {
    capabilityGoal,
    familyGoals,
    goalMeetingSide,
    goalNeedingSide,
} from "../../convex/cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../convex/cards/types";
import {
    capabilitiesOf,
    type UnreadCapabilityShape,
} from "../../convex/gre/ai/capabilities/derive";
import type { UnreadShape } from "../../convex/gre/ai/capabilities/types";
import {
    requirementShapes,
    type RequirementShape,
} from "../../convex/gre/ai/generatedVector/deckNeeds";
import type { TargetRegistry, TargetRow } from "./targets";

export const UNCOVERED_CAUSES = [
    "missing-row",
    "unmigrated-trigger",
    "unread-shape",
    "uncovered",
] as const;
export type UncoveredCause = (typeof UNCOVERED_CAUSES)[number];

/** One deck, as the definitions of its cards. `outside` names the cards
 *  the catalogue does not hold: nothing reads them. */
export interface CoverageDeck {
    readonly id: string;
    readonly cards: readonly ExpandedCardDefinition[];
    readonly outside: readonly string[];
}

/** One requirement of one card that no card of its deck meets. `need` is
 *  a Capability id, or a Deck Needs shape (`read.castCondition`). */
export interface UncoveredRequirement {
    readonly requirer: string;
    readonly need: string;
    readonly cause: UncoveredCause;
    /** The cards and sites behind the cause, `Name site: reason` — empty
     *  exactly when the cause is `uncovered`. */
    readonly evidence: readonly string[];
}

export interface DeckCoverage {
    readonly deck: string;
    /** Distinct cards read. */
    readonly cards: number;
    readonly outside: readonly string[];
    readonly uncovered: readonly UncoveredRequirement[];
}

const OUTSIDE_REASON = "not in the catalogue: nothing reads it";

/** Whether an unread shape sits on a hand-written trigger with no Trigger
 *  Head — read off the card, not off the reason's wording. */
function onUnmigratedTrigger(
    def: ExpandedCardDefinition,
    shape: UnreadShape
): boolean {
    const match = /^triggeredAbilities\[(\d+)\]$/.exec(shape.site);
    if (!match) return false;
    const ability = (def.triggeredAbilities ?? [])[Number(match[1])];
    return ability !== undefined && !ability.head && !ability.headless;
}

type Evidence = { readonly line: string; readonly trigger: boolean };

function evidenceOf(def: ExpandedCardDefinition, shape: UnreadShape): Evidence {
    return {
        line: `${def.name} ${shape.site}: ${shape.reason}`,
        trigger: onUnmigratedTrigger(def, shape),
    };
}

/** The family a goal key belongs to (a family id is its own). */
function familyOfGoal(goal: string): string {
    return capabilityGoal(goal)?.family.id ?? goal;
}

function causeOf(evidence: readonly Evidence[]): UncoveredCause {
    if (evidence.some((e) => e.trigger)) return "unmigrated-trigger";
    return evidence.length > 0 ? "unread-shape" : "uncovered";
}

/** What could hide a card meeting goal `capability` in the deck: each
 *  card's unread shapes on its family's meeting side, each body no rule
 *  reads, each card outside the catalogue. */
function meetingBlindSpots(deck: CoverageDeck, capability: string): Evidence[] {
    const out: Evidence[] = [];
    const family = familyOfGoal(capability);
    for (const def of deck.cards) {
        const derived = capabilitiesOf(def);
        for (const shape of derived.unread) {
            if (
                shape.family === family &&
                shape.relation === goalMeetingSide(capability)
            )
                out.push(evidenceOf(def, shape));
        }
        for (const shape of derived.opaque) out.push(evidenceOf(def, shape));
    }
    for (const name of deck.outside)
        out.push({ line: `${name}: ${OUTSIDE_REASON}`, trigger: false });
    return out;
}

/** A Deck Needs shape the vector reads: a real requirement no row names. */
function isReadShape(shape: RequirementShape): boolean {
    return shape.startsWith("read.");
}

/** Every requirement of `deck` that no card of it meets, with its cause.
 *  Order: cards in deck order; per card, needed goals in rule order,
 *  then unread needing shapes, then Deck Needs shapes. */
export function deckCoverage(deck: CoverageDeck): DeckCoverage {
    const met = new Set<string>();
    for (const def of deck.cards)
        for (const id of capabilitiesOf(def).meets) met.add(id);
    const listIds = deck.cards.map((def) => def.id);
    const blindSpots = new Map<string, Evidence[]>();
    const blindSpotsOf = (capability: string): Evidence[] => {
        let spots = blindSpots.get(capability);
        if (!spots) {
            spots = meetingBlindSpots(deck, capability);
            blindSpots.set(capability, spots);
        }
        return spots;
    };
    const uncovered: UncoveredRequirement[] = [];
    const push = (requirer: string, need: string, evidence: Evidence[]) =>
        uncovered.push({
            requirer: requirer,
            need,
            cause: causeOf(evidence),
            evidence: evidence.map((e) => e.line),
        });

    for (const def of deck.cards) {
        const derived = capabilitiesOf(def);
        for (const capability of derived.needs) {
            if (!met.has(capability))
                push(def.name, capability, blindSpotsOf(capability));
        }
        // A requirement the rule could not read on the card itself: named,
        // by its family, when no card of the deck meets a goal of that
        // family it may be asking for.
        const unreadAsks = new Map<string, UnreadCapabilityShape[]>();
        for (const shape of derived.unread) {
            if (shape.relation !== goalNeedingSide(shape.family)) continue;
            const goals = familyGoals(shape.family).map((goal) => goal.key);
            if (goals.some((goal) => met.has(goal))) continue;
            if (goals.some((goal) => derived.needs.includes(goal))) continue;
            const shapes = unreadAsks.get(shape.family) ?? [];
            shapes.push(shape);
            unreadAsks.set(shape.family, shapes);
        }
        for (const [capability, shapes] of unreadAsks)
            push(
                def.name,
                capability,
                shapes.map((shape) => evidenceOf(def, shape))
            );
        for (const shape of requirementShapes(def, listIds)) {
            if (shape === "read.capability") continue;
            const line = `${def.name}: ${shape}`;
            if (isReadShape(shape))
                uncovered.push({
                    requirer: def.name,
                    need: shape,
                    cause: "missing-row",
                    evidence: [`${line} — no Capability Registry row names it`],
                });
            else push(def.name, shape, [{ line, trigger: false }]);
        }
    }
    return {
        deck: deck.id,
        cards: deck.cards.length,
        outside: [...deck.outside],
        uncovered,
    };
}

// ── Targets ────────────────────────────────────────────────────────────────

/** The Target kinds that stand for decks (`targetDecks`): a set or a
 *  format is a card pool no one plays as a deck. */
const DECK_KINDS: ReadonlySet<TargetRow["kind"]> = new Set([
    "deck-list",
    "name-list",
]);

/** The registry rows the report reads: the named ones, else every deck Target
 *  (`DECK_KINDS`) — only the ranked ones with `priority` at most `maxPriority`
 *  when it is given — in rank order, then registry order. */
export function coverageTargets(
    registry: TargetRegistry,
    options: {
        readonly targets?: readonly string[];
        readonly maxPriority?: number;
    }
): TargetRow[] {
    const named = options.targets ?? [];
    if (named.length > 0) {
        return named.map((id) => {
            const row = registry.targets.find((t) => t.id === id);
            if (!row)
                throw new Error(`no Target \`${id}\` in the Target registry`);
            return row;
        });
    }
    const { maxPriority } = options;
    const rank = (row: TargetRow) => row.priority ?? Number.MAX_SAFE_INTEGER;
    const decks = registry.targets
        .filter(
            (row) =>
                DECK_KINDS.has(row.kind) &&
                (maxPriority === undefined || rank(row) <= maxPriority)
        )
        .sort((a, b) => rank(a) - rank(b));
    if (decks.length === 0)
        throw new Error(
            maxPriority === undefined
                ? "the registry holds no deck Target"
                : `no deck Target in the registry ranks at priority ${maxPriority} or above`
        );
    return decks;
}

/** A deck of a Target, as card names. */
export interface NamedDeck {
    readonly id: string;
    readonly names: readonly string[];
}

/** The decks a Target row stands for. A deck-list's decks are read on their
 *  main deck; a name-list is one pool. Other kinds are not decks. */
export function targetDecks(
    row: TargetRow,
    read: {
        readonly decks: (row: TargetRow) => readonly {
            slug: string;
            main: readonly { name: string }[];
        }[];
        readonly names: (row: TargetRow) => readonly string[];
    }
): NamedDeck[] {
    switch (row.kind) {
        case "deck-list":
            return read.decks(row).map((deck) => ({
                id: `${row.id}/${deck.slug}`,
                names: deck.main.map((entry) => entry.name),
            }));
        case "name-list":
            return [{ id: row.id, names: read.names(row) }];
        default:
            throw new Error(
                `Target \`${row.id}\` is a ${row.kind}: a coverage report reads decks (deck-list) or a pool (name-list)`
            );
    }
}

/** The definitions of a deck's names, distinct, in deck order. A double-
 *  faced card's full name falls back to its front face. */
export function resolveDeck(
    deck: NamedDeck,
    lookup: (name: string) => ExpandedCardDefinition | null
): CoverageDeck {
    const cards: ExpandedCardDefinition[] = [];
    const seen = new Set<string>();
    const outside: string[] = [];
    for (const name of deck.names) {
        const def =
            lookup(name) ??
            (name.includes(" // ") ? lookup(name.split(" // ")[0]!) : null);
        if (!def) {
            if (!outside.includes(name)) outside.push(name);
            continue;
        }
        if (seen.has(def.id)) continue;
        seen.add(def.id);
        cards.push(def);
    }
    return { id: deck.id, cards, outside };
}

// ── Candidate rows ─────────────────────────────────────────────────────────

/** A requirement no row names, grouped by its shape over every deck read. */
export interface CandidateRow {
    readonly need: string;
    /** Distinct requiring cards, sorted. */
    readonly requirers: readonly string[];
    /** Decks it was found in, in report order. */
    readonly decks: readonly string[];
    /** Whether the requirer half of the promotion bar (ADR 0192, Decision
     *  8: two payoffs, two enablers) is met; the other half is the
     *  owner's to name. */
    readonly twoRequirers: boolean;
}

export function candidateRows(
    coverages: readonly DeckCoverage[]
): CandidateRow[] {
    const byNeed = new Map<
        string,
        { requirers: Set<string>; decks: string[] }
    >();
    for (const coverage of coverages) {
        for (const req of coverage.uncovered) {
            if (req.cause !== "missing-row") continue;
            const row = byNeed.get(req.need) ?? {
                requirers: new Set<string>(),
                decks: [],
            };
            row.requirers.add(req.requirer);
            if (!row.decks.includes(coverage.deck))
                row.decks.push(coverage.deck);
            byNeed.set(req.need, row);
        }
    }
    return [...byNeed.entries()]
        .map(([need, row]) => ({
            need,
            requirers: [...row.requirers].sort(),
            decks: row.decks,
            twoRequirers: row.requirers.size >= 2,
        }))
        .sort(
            (a, b) =>
                b.requirers.length - a.requirers.length ||
                (a.need < b.need ? -1 : 1)
        );
}

// ── Report ─────────────────────────────────────────────────────────────────

/** Per cause, how many requirements of `coverages` carry it. */
export function causeCounts(
    coverages: readonly DeckCoverage[]
): Record<UncoveredCause, number> {
    const counts = Object.fromEntries(
        UNCOVERED_CAUSES.map((cause) => [cause, 0])
    ) as Record<UncoveredCause, number>;
    for (const coverage of coverages)
        for (const req of coverage.uncovered) counts[req.cause] += 1;
    return counts;
}

export interface TargetReport {
    readonly target: string;
    readonly decks: readonly DeckCoverage[];
}

/** The report as markdown: per Target the decks read and the count per
 *  cause, then every uncovered requirement, then the candidate rows. */
export function formatCoverageReport(reports: readonly TargetReport[]): string {
    const lines: string[] = [];
    const header = `| deck | cards | outside | ${UNCOVERED_CAUSES.join(" | ")} |`;
    const rule = `| --- | ---: | ---: | ${UNCOVERED_CAUSES.map(() => "---:").join(" | ")} |`;
    for (const report of reports) {
        lines.push(`### ${report.target}`, "", header, rule);
        for (const deck of report.decks) {
            const counts = causeCounts([deck]);
            lines.push(
                `| ${deck.deck} | ${deck.cards} | ${deck.outside.length} | ${UNCOVERED_CAUSES.map((c) => counts[c]).join(" | ")} |`
            );
        }
        const total = causeCounts(report.decks);
        lines.push(
            `| **all ${report.decks.length}** | | | ${UNCOVERED_CAUSES.map((c) => total[c]).join(" | ")} |`,
            ""
        );
        for (const deck of report.decks) {
            if (deck.uncovered.length === 0 && deck.outside.length === 0)
                continue;
            lines.push(`- **${deck.deck}**`);
            for (const name of deck.outside)
                lines.push(`  - outside the catalogue: ${name}`);
            for (const req of deck.uncovered) {
                lines.push(
                    `  - ${req.requirer} — \`${req.need}\` — ${req.cause}`
                );
                for (const e of req.evidence) lines.push(`    - ${e}`);
            }
        }
        lines.push("");
    }
    const candidates = candidateRows(reports.flatMap((r) => r.decks));
    lines.push("### Candidate rows", "");
    if (candidates.length === 0)
        lines.push("None: no requirement lacks a row.");
    for (const c of candidates)
        lines.push(
            `- \`${c.need}\` — ${c.requirers.length} requirer(s)${c.twoRequirers ? " (requirer half of the bar met)" : ""}: ${c.requirers.join(", ")}`
        );
    return `${lines.join("\n")}\n`;
}

// ── Arguments ──────────────────────────────────────────────────────────────

export interface CapabilityCoverageArgs {
    readonly targets: readonly string[];
    readonly maxPriority?: number;
}

export function parseCapabilityCoverageArgs(
    argv: readonly string[]
): CapabilityCoverageArgs {
    const targets: string[] = [];
    let maxPriority: number | undefined;
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        const value = argv[i + 1];
        if (flag === "--target" && value !== undefined) {
            targets.push(value);
            i++;
        } else if (flag === "--max-priority" && value !== undefined) {
            maxPriority = Number(value);
            if (!Number.isInteger(maxPriority) || maxPriority < 1)
                throw new Error(
                    `--max-priority takes a positive integer, not \`${value}\``
                );
            i++;
        } else {
            throw new Error(
                `unknown argument \`${flag}\` — usage: capability:coverage [--target <id>]… [--max-priority <n>]`
            );
        }
    }
    return {
        targets,
        ...(maxPriority === undefined ? {} : { maxPriority }),
    };
}
