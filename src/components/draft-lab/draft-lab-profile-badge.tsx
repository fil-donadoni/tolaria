// Unreviewed Card Profile badge (issue #1612: "surface unreviewed profiles
// visibly"). A Card Profile is LLM-seeded and human-reviewed (ADR 0072); one
// with an unreviewed layer (`convex/limited/cardProfilesCore.ts`'s
// `isCardProfileReviewed`: a layer carrying data whose `reviewed` flag is
// still `false`) must be obvious wherever the card it describes appears in a
// pick. Renders nothing for a card with no profile at all, or one whose
// every layer is reviewed.
import {
    isCardProfileReviewed,
    type CardProfile,
} from "@convex/limited/cardProfilesCore";
import { ControlTooltip } from "~/components/ui/control-tooltip";

export default function DraftLabProfileBadge({
    profile,
}: {
    profile: CardProfile | null;
}) {
    if (!profile || isCardProfileReviewed(profile)) return null;
    return (
        <ControlTooltip
            label="Card Profile is LLM-seeded and has not been human-reviewed"
            trigger={
                <span className="rounded-sm bg-signal-opponent/20 px-1 py-0.5 text-[9px] font-bold tracking-wide text-signal-opponent uppercase">
                    unreviewed
                </span>
            }
        />
    );
}
