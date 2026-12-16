import type { PendingTarget } from "~/types/game";
import {
    describeTargetProgress,
    formatTargetLabel,
} from "~/lib/target-progress";

export type TargetRequestView = {
    /** The band's instruction line ("select a creature"). */
    hint: string;
    /** "1 of 3": picks made against the count the requirement names. */
    progress: string;
    /** Done is offered on a ranged count only; a fixed count commits itself. */
    done: { shown: boolean; enabled: boolean };
    /** What the cancel button says (CR 115.7: a retarget keeps its targets). */
    cancelLabel: "Cancel" | "Keep targets";
};

/** What the desktop pod says while the viewer chooses targets (CR 601.2c,
 *  issue #11647). Pure, so the words are pinned away from React; the same
 *  progress helpers the mobile target banner reads. */
export function describeTargetRequest(
    pending: PendingTarget
): TargetRequestView {
    const picked = pending.selected.length;
    const label = formatTargetLabel(
        pending.targetType,
        pending.zone,
        pending.controller,
        pending.spellStackKind,
        pending.typeOrSubtypeFilter
    );
    const { hint, minReached, maxReached } = describeTargetProgress(
        pending.count,
        picked,
        label
    );
    const { count } = pending;
    const total =
        typeof count === "number"
            ? String(count)
            : count.max !== undefined
              ? String(count.max)
              : `${count.min}+`;
    return {
        hint,
        progress: `${picked} of ${total}`,
        done: {
            shown: typeof count !== "number" && !maxReached,
            enabled: minReached,
        },
        cancelLabel:
            pending.kind === "copy-retarget" || pending.kind === "retarget"
                ? "Keep targets"
                : "Cancel",
    };
}
