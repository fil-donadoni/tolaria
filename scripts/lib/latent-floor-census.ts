/**
 * The Latent Floor census (issue #12186, PRD issue #11483): every card the
 * non-creature Latent Floor (`8 + MV × 10`) holds up, attributed to the
 * Blocker classes that keep its script from being a Complete Script, and the
 * class guard over the committed tracking table
 * (`data/latent-floor-blockers.json`).
 *
 * The Blockers are read from `completeScriptBlockers`, the one authority the
 * valuation's `isCompleteScript` reads too: this module never re-derives
 * completeness. The floor's role per card is read from `latentValue` itself
 * (the reading with the floor against the same reading with it dropped), so
 * neither is a second copy of the valuation.
 *
 * The guard is on CLASSES, never cards: a new card joining a tracked class
 * is fine, so card rollout never reds here.
 */

import { completeScriptBlockers } from "../../convex/gre/ai/cardScriptValue";
import { dslLatentPieces, latentValue } from "../../convex/gre/cardValue";
import { manaValue } from "../../convex/gre/constants";
import type { ExpandedCardDefinition } from "../../convex/cards/types";

/** How the floor sets a held card's context-free hand worth. */
export type FloorRole =
    /** No spell and no standing reading: the floor is its whole worth. */
    | "floor-alone"
    /** A partial reading the floor lifts the card above. */
    | "uplift"
    /** A partial reading at or above the floor: held, but not binding. */
    | "not-binding";

export interface FloorHeldCard {
    id: string;
    name: string;
    handWritten: boolean;
    blockers: readonly string[];
    role: FloorRole;
}

/** One row of the tracking table: a Blocker class and the issue that owns
 *  closing it. */
export interface BlockerTrackingRow {
    class: string;
    issue: number;
    note?: string;
}

/** True for the population the floor applies to: a non-creature, non-land
 *  card with no `aiValue` override. */
export function inFloorPopulation(def: ExpandedCardDefinition): boolean {
    return (
        !def.types.includes("Creature") &&
        !def.types.includes("Land") &&
        def.aiValue === undefined
    );
}

/** The floor's role in `def`'s context-free hand worth (read as the hand
 *  face is: no board). */
export function floorRole(def: ExpandedCardDefinition): FloorRole {
    const pieces = dslLatentPieces(def);
    // Every partial reading `latentValue` weighs the floor against: a spell
    // script, a standing reading, and what only the hand face reads (an ETB
    // Ability, the mana source it becomes).
    if (
        pieces.dslSpellValue === undefined &&
        pieces.dslStandingAbilityValue === undefined &&
        pieces.dslEtbAbilityValue === undefined &&
        pieces.manaSourceShape === undefined
    ) {
        return "floor-alone";
    }
    const chars = {
        isCreature: false,
        power: 0,
        toughness: 0,
        manaValue: manaValue(def.manaCost),
        staticAbilities: def.staticAbilities ?? [],
        ...pieces,
    };
    const held = latentValue(chars);
    const unfloored = latentValue({ ...chars, dslScriptComplete: true });
    return held > unfloored ? "uplift" : "not-binding";
}

/** Every INCOMPLETE card of `defs` in the population: not a Complete Script,
 *  so the floor stands under its reading. `isHandWritten` tells a hand-written
 *  id from a compiled one. */
export function incompleteCards(
    defs: Iterable<ExpandedCardDefinition>,
    isHandWritten: (id: string) => boolean
): FloorHeldCard[] {
    const out: FloorHeldCard[] = [];
    // oxlint-disable-next-line tolaria/no-for-of -- an iterable or generator, not an array (issue #10126)
    for (const def of defs) {
        if (!inFloorPopulation(def)) continue;
        const blockers = completeScriptBlockers(def);
        if (blockers.length === 0) continue;
        out.push({
            id: def.id,
            name: def.name,
            handWritten: isHandWritten(def.id.split("#")[0]),
            blockers,
            role: floorRole(def),
        });
    }
    return out;
}

/** The cards the floor HOLDS UP: incomplete, and the floor sets their hand
 *  worth (their whole worth, or a lift above a partial reading). */
export function floorHeld(
    incomplete: readonly FloorHeldCard[]
): FloorHeldCard[] {
    return incomplete.filter((c) => c.role !== "not-binding");
}

export interface BlockerClassCount {
    class: string;
    cards: number;
    sole: number;
    examples: string[];
}

/** Per Blocker class: the cards it holds, the cards it is the ONLY Blocker
 *  of, and the first `exampleCount` names. Most cards first. */
export function blockerClassCounts(
    held: readonly FloorHeldCard[],
    exampleCount = 3
): BlockerClassCount[] {
    const byClass = new Map<string, BlockerClassCount>();
    for (let i = 0; i < held.length; i++) {
        const card = held[i];
        for (let j = 0; j < card.blockers.length; j++) {
            const cls = card.blockers[j];
            let row = byClass.get(cls);
            if (row === undefined) {
                row = { class: cls, cards: 0, sole: 0, examples: [] };
                byClass.set(cls, row);
            }
            row.cards++;
            if (card.blockers.length === 1) row.sole++;
            if (row.examples.length < exampleCount)
                row.examples.push(card.name);
        }
    }
    return [...byClass.values()].sort(
        (a, b) => b.cards - a.cards || a.class.localeCompare(b.class)
    );
}

export interface BlockerGuardVerdict {
    /** Classes a floor-held card carries that no row names. */
    untracked: BlockerClassCount[];
    /** Rows whose class no incomplete card carries anymore. */
    stale: BlockerTrackingRow[];
}

/** The class guard: every class a floor-held card carries (`held`) has a
 *  row, and every row names a class some incomplete card (`incomplete`, the
 *  held ones and those whose partial reading clears the floor) still
 *  carries — so a reading that lifts a class's one card above its floor does
 *  not stale a class that still blocks it. */
export function checkBlockerTracking(
    held: readonly BlockerClassCount[],
    rows: readonly BlockerTrackingRow[],
    incomplete: readonly BlockerClassCount[] = held
): BlockerGuardVerdict {
    const tracked = new Set(rows.map((r) => r.class));
    const carried = new Set(incomplete.map((c) => c.class));
    return {
        untracked: held.filter((c) => !tracked.has(c.class)),
        stale: rows.filter((r) => !carried.has(r.class)),
    };
}

/** The guard's verdict as the lines a red prints: class, examples, the fix. */
export function formatBlockerGuard(verdict: BlockerGuardVerdict): string[] {
    const lines: string[] = [];
    for (let i = 0; i < verdict.untracked.length; i++) {
        const c = verdict.untracked[i];
        lines.push(
            `untracked Blocker class ${c.class} (${c.cards} cards, e.g. ${c.examples.join(", ")}): ` +
                `add a row naming its tracking issue to data/latent-floor-blockers.json ` +
                `(a slice of PRD issue #11483, or issue #11483 itself while uncut)`
        );
    }
    for (let i = 0; i < verdict.stale.length; i++) {
        const r = verdict.stale[i];
        lines.push(
            `stale row ${r.class} (issue #${r.issue}): no incomplete card carries it — prune it from data/latent-floor-blockers.json`
        );
    }
    return lines;
}

/** The census report: population, floor role, per-class table. */
export function formatCensus(
    incomplete: readonly FloorHeldCard[],
    rows: readonly BlockerTrackingRow[]
): string {
    const held = floorHeld(incomplete);
    const hand = held.filter((c) => c.handWritten).length;
    const role = (r: FloorRole) =>
        incomplete.filter((c) => c.role === r).length;
    const multi = held.filter(
        (c) => new Set(c.blockers.map(blockerFamily)).size > 1
    ).length;
    const issueOf = new Map(rows.map((r) => [r.class, r.issue]));
    const counts = blockerClassCounts(held);
    const lines = [
        "| population | cards |",
        "| --- | --- |",
        `| floor-held (non-creature, non-land, no aiValue, incomplete, floor binding) | ${held.length} |`,
        `| — hand-written | ${hand} |`,
        `| — compiled | ${held.length - hand} |`,
        `| — floor is the whole worth (no partial reading) | ${role("floor-alone")} |`,
        `| — floor lifts a partial reading | ${role("uplift")} |`,
        `| — blockers from more than one family | ${multi} |`,
        `| incomplete, partial reading at or above the floor (not held) | ${role("not-binding")} |`,
        "",
        "Floor-held cards per Blocker class:",
        "",
        "| blocker class | cards | sole blocker | tracked by | examples |",
        "| --- | --- | --- | --- | --- |",
    ];
    for (let i = 0; i < counts.length; i++) {
        const c = counts[i];
        const issue = issueOf.get(c.class);
        lines.push(
            `| \`${c.class}\` | ${c.cards} | ${c.sole} | ${issue === undefined ? "UNTRACKED" : `issue #${issue}`} | ${c.examples.join(", ")} |`
        );
    }
    return `${lines.join("\n")}\n`;
}

/** A Blocker's family: the part of its key before the first `:`. */
export function blockerFamily(blocker: string): string {
    const colon = blocker.indexOf(":");
    return colon === -1 ? blocker : blocker.slice(0, colon);
}
