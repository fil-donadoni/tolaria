// `bun run capability:counts` (ADR 0192 Amendment I, point 6): over the
// catalogue, per family, how many of its enablers have a count a rule can
// read — the measurement owed before an enabler quantity is promised for a
// family. A research report: it gates nothing, and names no threshold.
//
// HOW A COUNT IS READ, per family:
//
//   * `quantities` — the family's enabler rule reads how much its cards give
//     (`CapabilityFamily.quantities`): a count is readable when the rule
//     reported no enabler shape of the card unread.
//   * `magnitude` — the family's enabler carries a magnitude the rule reads
//     (`tokens-made`): the same test.
//   * `proxy` — no rule reads the enabler's count yet. Read instead: every
//     amount the card's scripts state is a literal. A proxy over the whole
//     card, not over the means that enables the goal: an amount elsewhere on
//     the card (a damage X) makes it unreadable, an enabling means stated by
//     no amount (one card, itself) leaves it readable.
//
// Whatever the reading, a card with a body no rule can read (an imperative
// closure with no script) has no readable count. An enabler is a card on the
// family's enabler side (`derivedSides`), the side that meets the goal or the
// side that states it alike.
//
// For a family whose rule reads quantities, a second table per variant: its
// enablers, those with a literal count, the chosen ones and the repeatable
// ones (`EnablerQuantities`).

import {
    CAPABILITY_FAMILIES,
    type CapabilityFamily,
} from "../../convex/cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../convex/cards/types";
import {
    capabilitiesOf,
    derivedSides,
} from "../../convex/gre/ai/capabilities/derive";
import type { EnablerQuantities } from "../../convex/gre/ai/capabilities/types";
import { scriptedSitesOf } from "../../convex/gre/ai/capabilities/rules/sites";

/** How a family's enabler count is read. */
export type CountReading = "quantities" | "magnitude" | "proxy";

/** One family's census. */
export interface FamilyCountRow {
    readonly family: string;
    readonly reading: CountReading;
    readonly enablers: number;
    readonly readable: number;
}

/** The Op fields that state how many: cards, damage, tokens, a look. */
const AMOUNT_FIELDS: readonly string[] = [
    "count",
    "amount",
    "look",
    "take",
    "times",
];

/** Whether every amount `def`'s scripts state is a literal (a number, or an
 *  "up to N" range with a literal ceiling). */
export function statesLiteralAmounts(def: ExpandedCardDefinition): boolean {
    return scriptedSitesOf(def).every((site) =>
        site.ops.every((op) => {
            const fields = op as unknown as Readonly<Record<string, unknown>>;
            return AMOUNT_FIELDS.every((key) => isLiteral(fields[key]));
        })
    );
}

function isLiteral(value: unknown): boolean {
    if (value === undefined || typeof value === "number") return true;
    if (value === null || typeof value !== "object") return false;
    const range = value as Readonly<Record<string, unknown>>;
    return "min" in range && "max" in range && typeof range.max === "number";
}

function readingOf(family: CapabilityFamily): CountReading {
    if (family.quantities.length > 0) return "quantities";
    return family.magnitude === "tokens-made" ? "magnitude" : "proxy";
}

/** Per family of `CAPABILITY_FAMILIES`, in order: its enablers among
 *  `definitions` and how many have a readable count. */
export function readEnablerCounts(
    definitions: Iterable<ExpandedCardDefinition>
): FamilyCountRow[] {
    const rows = CAPABILITY_FAMILIES.map((family) => ({
        family: family.id,
        reading: readingOf(family),
        enablers: 0,
        readable: 0,
    }));
    for (const def of definitions) {
        const derived = capabilitiesOf(def);
        const enabler = derivedSides(derived).enabler;
        CAPABILITY_FAMILIES.forEach((family, f) => {
            const enables = enabler.some(
                (goal) => goal === family.id || goal.startsWith(`${family.id}.`)
            );
            if (!enables) return;
            const row = rows[f];
            row.enablers++;
            const readable =
                derived.opaque.length === 0 &&
                (row.reading === "proxy"
                    ? statesLiteralAmounts(def)
                    : !derived.unread.some(
                          (shape) =>
                              shape.family === family.id &&
                              shape.relation === "enabler"
                      ));
            if (readable) row.readable++;
        });
    }
    return rows;
}

/** One goal's quantities over its enablers. */
export interface GoalQuantityRow {
    readonly goal: string;
    readonly enablers: number;
    /** Enablers with no count computed in play among their means, and no
     *  body a rule cannot read. */
    readonly literal: number;
    readonly chosen: number;
    readonly repeatable: number;
}

/** Per goal whose family reads quantities, in goal order: its enablers among
 *  `definitions`, and how many carry each quantity. */
export function readGoalQuantities(
    definitions: Iterable<ExpandedCardDefinition>
): GoalQuantityRow[] {
    const rows = new Map<string, GoalQuantityRow>();
    for (const family of CAPABILITY_FAMILIES) {
        if (family.quantities.length === 0) continue;
        const goals =
            family.variants.length === 0
                ? [family.id]
                : family.variants.map((v) => `${family.id}.${v.id}`);
        for (const goal of goals) {
            rows.set(goal, {
                goal,
                enablers: 0,
                literal: 0,
                chosen: 0,
                repeatable: 0,
            });
        }
    }
    for (const def of definitions) {
        const derived = capabilitiesOf(def);
        derived.meets.forEach((goal, i) => {
            const row = rows.get(goal);
            const quantities: EnablerQuantities | null = derived.quantities[i];
            if (row === undefined || quantities === null) return;
            const family = goal.split(".")[0];
            const computed =
                derived.opaque.length > 0 ||
                derived.unread.some(
                    (shape) =>
                        shape.family === family && shape.relation === "enabler"
                );
            rows.set(goal, {
                goal,
                enablers: row.enablers + 1,
                literal: row.literal + (computed ? 0 : 1),
                chosen: row.chosen + quantities.chosen,
                repeatable: row.repeatable + quantities.repeatable,
            });
        });
    }
    return [...rows.values()];
}

/** The per-goal quantities as a markdown table. */
export function formatGoalQuantityReport(
    rows: readonly GoalQuantityRow[]
): string {
    const lines = [
        "| goal | enablers | literal count | chosen | repeatable |",
        "| --- | ---: | ---: | ---: | ---: |",
    ];
    for (const row of rows) {
        lines.push(
            `| \`${row.goal}\` | ${row.enablers} | ${row.literal} | ${row.chosen} | ${row.repeatable} |`
        );
    }
    return `${lines.join("\n")}\n`;
}

/** The report as a markdown table. */
export function formatCountReport(rows: readonly FamilyCountRow[]): string {
    const lines = [
        "| family | count read by | enablers | readable count | share |",
        "| --- | --- | ---: | ---: | ---: |",
    ];
    for (const row of rows) {
        const share =
            row.enablers === 0
                ? "—"
                : `${Math.round((row.readable / row.enablers) * 100)}%`;
        lines.push(
            `| \`${row.family}\` | ${row.reading} | ${row.enablers} | ${row.readable} | ${share} |`
        );
    }
    return `${lines.join("\n")}\n`;
}
