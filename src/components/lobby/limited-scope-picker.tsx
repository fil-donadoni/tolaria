import type { DraftableSetInfo } from "~/hooks/useLimitedEvent";
import EmptyState from "~/components/ui/empty-state";
import SegmentedControl from "~/components/ui/segmented-control";

/** Human-facing scope label — mirrors
 *  `limited-setup-source-step.tsx`'s `packSourceLabel`: the Vintage Cube
 *  pool source (ADR 0062) shows a proper name, every real set shows its
 *  uppercased code. */
function scopeLabel(set: DraftableSetInfo): string {
    return set.isCube ? "Vintage Cube" : set.setCode.toUpperCase();
}

interface LimitedScopePickerProps {
    /** Every Draftable Set/the Vintage Cube (PRD #1296: "any Draftable Set or
     *  the Vintage Cube") — a non-Draftable set is filtered out by the
     *  caller before this renders, mirroring the create-event dialog's
     *  selectability gate. */
    scopes: DraftableSetInfo[];
    value: string | undefined;
    onChange: (scope: string) => void;
    /** Accessible name for the radiogroup — each Admin editor names its own
     *  scope axis ("Rating Scope" / "Profile Scope") so two pickers on the
     *  same Lobby page stay distinguishable to a screen reader and to a
     *  `getByRole("radiogroup", { name })` query. */
    ariaLabel: string;
}

/** Radiogroup scope picker shared by the Lobby's per-scope Admin editors —
 *  the Pick Rating editor (PRD #1296 Slice C, issue #1300) and the Card
 *  Profile editor (PRD #1607, issue #1614). Both edit rows keyed by the SAME
 *  `(scope, cardId)` Pack Source scope space over the SAME `listScopeCards`
 *  enumeration, so they pick a scope with ONE component rather than two
 *  copies that could drift apart on which scopes are selectable or how the
 *  Vintage Cube is labelled. Same interaction shape as
 *  `limited-setup-source-step.tsx`'s Pack Source picker, so an admin
 *  already familiar with that control recognizes this one immediately. */
export default function LimitedScopePicker({
    scopes,
    value,
    onChange,
    ariaLabel,
}: LimitedScopePickerProps) {
    if (scopes.length === 0) {
        return (
            <EmptyState
                message="No Draftable Sets available yet."
                className="text-xs"
            />
        );
    }

    return (
        <SegmentedControl
            ariaLabel={ariaLabel}
            className="flex-wrap"
            options={scopes.map((set) => ({
                value: set.setCode,
                label: scopeLabel(set),
            }))}
            value={value ?? ""}
            onChange={onChange}
        />
    );
}
