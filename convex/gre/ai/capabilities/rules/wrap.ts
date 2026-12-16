// A family whose rule is not yet rewritten (ADR 0192 Amendment I, point 4):
// the readings of the registry rows it replaces, each wrapped as the variant
// its row maps to (`CapabilityRow.goal`), make up the family's one rule per
// role. A row whose goal is in another family, or retired, is refused at
// module load: the mapping is the registry's, never this file's.

import { CAPABILITY_REGISTRY } from "../../../../cards/capabilityRegistry";
import type { ExpandedCardDefinition } from "../../../../cards/types";
import type {
    CapabilityRule,
    FamilyMeetsReading,
    FamilyNeedsReading,
    MeetsReading,
    NeedsReading,
    RowRule,
    UnreadShape,
    VariantNeed,
} from "../types";

/** The variant of `family` a registry row is read as. */
function variantOfRow(family: string, rowId: string): string | null {
    const goal = CAPABILITY_REGISTRY.find((row) => row.id === rowId)?.goal;
    if (goal === undefined || "retired" in goal || goal.family !== family) {
        throw new Error(
            `capability rules: row ${rowId} is not read as a goal of ${family}`
        );
    }
    return goal.variant;
}

/** One family's two rules, out of the row readings `rows` — each row's
 *  reading answering for its variant. The first firing row's magnitude and
 *  home ride with the family's reading. */
export function wrappedFamilyRules(
    family: string,
    rows: readonly RowRule[]
): readonly CapabilityRule[] {
    const meets: {
        variant: string | null;
        read: (def: ExpandedCardDefinition) => MeetsReading;
    }[] = [];
    const needs: {
        variant: string | null;
        read: (def: ExpandedCardDefinition) => NeedsReading;
    }[] = [];
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const variant = variantOfRow(family, row.capability);
        if (row.role === "meets") meets.push({ variant, read: row.read });
        else needs.push({ variant, read: row.read });
    }
    const readMeets = (def: ExpandedCardDefinition): FamilyMeetsReading => {
        const variants: (string | null)[] = [];
        const unread: UnreadShape[] = [];
        let magnitude: number | undefined;
        let worksFrom: MeetsReading["worksFrom"];
        for (let i = 0; i < meets.length; i++) {
            const reading = meets[i].read(def);
            unread.push(...reading.unread);
            if (!reading.fires || variants.includes(meets[i].variant)) continue;
            if (variants.length === 0) {
                magnitude = reading.magnitude;
                worksFrom = reading.worksFrom;
            }
            variants.push(meets[i].variant);
        }
        return {
            variants,
            ...(magnitude === undefined ? {} : { magnitude }),
            ...(worksFrom === undefined ? {} : { worksFrom }),
            unread,
        };
    };
    const readNeeds = (def: ExpandedCardDefinition): FamilyNeedsReading => {
        const out: VariantNeed[] = [];
        const unread: UnreadShape[] = [];
        for (let i = 0; i < needs.length; i++) {
            const reading = needs[i].read(def);
            unread.push(...reading.unread);
            if (!reading.fires) continue;
            if (out.some((need) => need.variant === needs[i].variant)) continue;
            out.push({ variant: needs[i].variant, asks: reading.asks });
        }
        return { needs: out, unread };
    };
    return [
        { family, role: "meets", read: readMeets },
        { family, role: "needs", read: readNeeds },
    ];
}
