/**
 * One set file through the trigger migration (ADR 0182 §6): plan each card,
 * prove each trigger, rewrite the proven cards, and prove the REWRITTEN FILE
 * again end to end before anything is written.
 *
 * The second proof imports the rewritten module (a scratch copy under
 * `node_modules/.cache`, ignored by git, its relative imports made absolute)
 * and compares each migrated card's fully expanded definition
 * (`expandDefinition`, the registry's seam) with the original's: every
 * triggered ability by `compareAbilities`, every other field by source text.
 * A card that disagrees there is dropped and the file rewritten again. So the
 * tool writes no descriptor it has not proven, on the very text it writes.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type {
    ExpandedCardDefinition,
    TriggeredAbility,
} from "../../../convex/cards/types";
import {
    DERIVED_RAW_FIELDS,
    DESCRIPTOR_FIELDS,
    factoryCandidates,
    inferredCandidates,
    proveCandidate,
    type CandidateSet,
    type Refusal,
} from "./candidates";
import { compareAbilities } from "./equivalence";
import { stableJson } from "./readSet";
import {
    rewriteSetSource,
    scanSetSource,
    type CardSite,
    type ProvenTrigger,
} from "./source";

export type TriggerOutcome =
    | {
          readonly id: string;
          readonly proven: true;
          readonly form: "factory" | "closure";
          readonly casesCompared: number;
      }
    | {
          readonly id: string;
          readonly proven: false;
          readonly refusal: Refusal;
      };

export interface CardPlan {
    readonly exportName: string;
    readonly name: string;
    readonly triggers: readonly TriggerOutcome[];
    /** Every trigger proven, and the rewritten file proved it again. */
    readonly migrated: boolean;
    /** Why a card whose triggers all proved was still not written. */
    readonly dropped?: string;
}

export interface SetPlan {
    readonly file: string;
    readonly cards: readonly CardPlan[];
    /** Corpus cases answered by both abilities in the end-to-end proof. */
    readonly eventsCompared: number;
    /** Always 0 for a written file: a disagreement drops the card. */
    readonly disagreements: number;
    readonly rewritten?: string;
}

const REPO = resolve(dirname(new URL(import.meta.url).pathname), "../../..");
const SCRATCH = join(REPO, "node_modules", ".cache", "trigger-migrate");

type Module = Record<string, unknown>;

function definitionsOf(mod: Module): Map<string, ExpandedCardDefinition> {
    const out = new Map<string, ExpandedCardDefinition>();
    for (const [name, value] of Object.entries(mod))
        if (
            typeof value === "function" &&
            (value as { builds?: unknown }).builds !== undefined
        )
            out.set(name, (value as () => ExpandedCardDefinition)());
    return out;
}

function candidatesFor(
    site: CardSite["sites"][number],
    old: TriggeredAbility
): CandidateSet {
    if (site.form === "other")
        return {
            ok: false,
            refusal: { item: "authoring form", detail: site.reason },
        };
    if (site.form === "factory")
        return factoryCandidates(
            site.factory,
            site.props.map((p) => p.name),
            old
        );
    for (const prop of site.props) {
        if (prop.name === "condition" || prop.name === "interveningIf")
            return {
                ok: false,
                refusal: {
                    item: `closure ${prop.name}`,
                    detail: "the TriggerCondition vocabulary cannot say a closure",
                },
            };
        if (
            !DESCRIPTOR_FIELDS.has(prop.name) &&
            !DERIVED_RAW_FIELDS.has(prop.name)
        )
            return {
                ok: false,
                refusal: {
                    item: `field ${prop.name}`,
                    detail: "no place in a Trigger Descriptor",
                },
            };
    }
    return inferredCandidates(old);
}

/** The refusal a failed proof reports: the corpus gap first (the closure read
 *  what the corpus never varies), else the first disagreeing field. */
function proofRefusal(
    kind: string,
    results: ReturnType<typeof proveCandidate>[]
): Refusal {
    const unvaried = results.find((r) => r.unvariedReads.length > 0);
    if (unvaried !== undefined)
        return {
            item: `unvaried read ${unvaried.unvariedReads[0]}`,
            detail: `the corpus does not vary ${unvaried.unvariedReads.join(", ")}`,
        };
    const d = results[0]?.disagreements[0];
    return {
        item: `${kind}: ${d?.field ?? "?"} differs`,
        detail: d?.detail ?? "no candidate",
    };
}

function planCard(
    site: CardSite,
    def: ExpandedCardDefinition | undefined
): { plan: CardPlan; proven: ProvenTrigger[] } {
    const name = def?.name ?? site.exportName;
    const olds = def?.triggeredAbilities ?? [];
    if (def === undefined || olds.length !== site.sites.length) {
        const refusal = {
            item: "authoring form",
            detail: `${olds.length} built triggers for ${site.sites.length} written`,
        };
        return {
            plan: {
                exportName: site.exportName,
                name,
                migrated: false,
                triggers: [{ id: site.exportName, proven: false, refusal }],
            },
            proven: [],
        };
    }
    const triggers: TriggerOutcome[] = [];
    const proven: ProvenTrigger[] = [];
    site.sites.forEach((s, i) => {
        const old = olds[i];
        const set = candidatesFor(s, old);
        if (!set.ok) {
            triggers.push({ id: old.id, proven: false, refusal: set.refusal });
            return;
        }
        const results = [];
        for (const candidate of set.candidates) {
            const result = proveCandidate(old, candidate);
            results.push(result);
            if (result.equivalent && s.form !== "other") {
                proven.push({ site: s, candidate });
                triggers.push({
                    id: old.id,
                    proven: true,
                    form: s.form === "factory" ? "factory" : "closure",
                    casesCompared: result.casesCompared,
                });
                return;
            }
        }
        triggers.push({
            id: old.id,
            proven: false,
            refusal: proofRefusal(
                [...new Set(set.candidates.map((c) => c.head.kind))].join("|"),
                results
            ),
        });
    });
    const all = triggers.every((t) => t.proven);
    return {
        plan: { exportName: site.exportName, name, migrated: all, triggers },
        proven: all ? proven : [],
    };
}

/** The rewritten module, imported from a scratch copy. */
async function importRewritten(
    file: string,
    text: string,
    round: number
): Promise<Module> {
    mkdirSync(SCRATCH, { recursive: true });
    const absolute = text.replace(
        /(from\s+|import\s*\(\s*)"(\.{1,2}\/[^"]+)"/g,
        (_, lead: string, spec: string) =>
            `${lead}"${resolve(dirname(file), spec)}"`
    );
    const scratch = join(
        SCRATCH,
        `${file.replace(/[^A-Za-z0-9]+/g, "_")}.${process.pid}.${round}.ts`
    );
    writeFileSync(scratch, absolute);
    try {
        return (await import(scratch)) as Module;
    } finally {
        rmSync(scratch, { force: true });
    }
}

/** The end-to-end proof of one migrated card: its expanded definition, old
 *  and new. Returns the cases compared, or the first disagreement. */
function proveExpanded(
    expand: (d: ExpandedCardDefinition) => ExpandedCardDefinition,
    oldDef: ExpandedCardDefinition,
    newDef: ExpandedCardDefinition
): { cases: number } | { failure: string } {
    const a = expand(oldDef);
    const b = expand(newDef);
    const ta = a.triggeredAbilities ?? [];
    const tb = b.triggeredAbilities ?? [];
    if (ta.length !== tb.length)
        return { failure: `expanded ${ta.length} triggers vs ${tb.length}` };
    let cases = 0;
    for (let i = 0; i < ta.length; i++) {
        const r = compareAbilities(ta[i], tb[i]);
        if (ta[i].id !== tb[i].id)
            return { failure: `trigger ${i}: ${ta[i].id} vs ${tb[i].id}` };
        if (!r.equivalent)
            return {
                failure: `trigger ${ta[i].id}: ${r.disagreements[0]?.field ?? r.unvariedReads[0]} ${r.disagreements[0]?.detail ?? "unvaried"}`,
            };
        cases += r.casesCompared;
    }
    const rest = (d: ExpandedCardDefinition) => {
        const others: Record<string, unknown> = { ...d };
        delete others.triggeredAbilities;
        delete others.triggerDescriptors;
        return stableJson(others);
    };
    if (rest(a) !== rest(b))
        return { failure: "a field beside the triggers differs" };
    return { cases };
}

/**
 * Plans `file`; with a rewrite, proves the rewritten text end to end.
 * Writes nothing: the caller writes `rewritten` when it wants to.
 */
export async function planSet(file: string): Promise<SetPlan> {
    const text = readFileSync(file, "utf8");
    const sites = scanSetSource(text, file);
    if (sites.length === 0)
        return { file, cards: [], eventsCompared: 0, disagreements: 0 };
    const mod = (await import(file)) as Module;
    const defs = definitionsOf(mod);
    const planned = sites.map((site) => ({
        site,
        ...planCard(site, defs.get(site.exportName)),
    }));
    const cards = new Map(
        planned.map((p) => [p.site.exportName, p.plan] as const)
    );
    let chosen = planned.filter((p) => p.plan.migrated);
    if (chosen.length === 0)
        return {
            file,
            cards: [...cards.values()],
            eventsCompared: 0,
            disagreements: 0,
        };

    const { expandDefinition } = await import("../../../convex/cards/registry");
    for (let round = 0; chosen.length > 0; round++) {
        const rewritten = rewriteSetSource(
            text,
            chosen.map((p) => ({ site: p.site, proven: p.proven }))
        );
        const next = definitionsOf(
            await importRewritten(file, rewritten, round)
        );
        let eventsCompared = 0;
        const failed = new Set<string>();
        for (const p of chosen) {
            const oldDef = defs.get(p.site.exportName)!;
            const newDef = next.get(p.site.exportName);
            const r =
                newDef === undefined
                    ? { failure: "the rewritten module lost the export" }
                    : proveExpanded(expandDefinition, oldDef, newDef);
            if ("failure" in r) {
                failed.add(p.site.exportName);
                cards.set(p.site.exportName, {
                    ...p.plan,
                    migrated: false,
                    dropped: r.failure,
                });
            } else eventsCompared += r.cases;
        }
        if (failed.size === 0)
            return {
                file,
                cards: [...cards.values()],
                eventsCompared,
                disagreements: 0,
                rewritten,
            };
        chosen = chosen.filter((p) => !failed.has(p.site.exportName));
    }
    return {
        file,
        cards: [...cards.values()],
        eventsCompared: 0,
        disagreements: 0,
    };
}

/** Counts of one plan, for the receipt and the dry-run table. */
export function planCounts(plan: SetPlan) {
    let mechanical = 0;
    let refused = 0;
    let held = 0;
    for (const card of plan.cards)
        for (const t of card.triggers) {
            if (!t.proven) refused++;
            else if (card.migrated) mechanical++;
            else held++;
        }
    return { mechanical, refused, held };
}
