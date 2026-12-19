import type { CapabilitySampleRelation } from "@convex/cards/capabilityRegistry";
import { Checkbox } from "~/components/ui/checkbox";
import { Panel } from "~/components/ui/panel";
import type { ScopeCardProfile } from "~/hooks/useCardProfiles";
import CardProfileRelatedCards from "./card-profile-related-cards";
import type { SampleQuestion } from "./card-profiles-model";

interface CardProfileSampleFocusProps {
    question: SampleQuestion;
    /** The sample's side, or the hate role: the one question the owner
     *  answers. */
    side: CapabilitySampleRelation;
    checked: boolean;
    onToggle: () => void;
    disabled: boolean;
    cardName: string;
    /** Scope cards on the same side of the registry row, for comparison; not
     *  shown for a question no row stores. */
    related: readonly ScopeCardProfile[];
}

const SIDE_HEADING: Record<CapabilitySampleRelation, string> = {
    enabler: "Enabler",
    payoff: "Payoff",
    hate: "Hate",
};

/** The focus dialog's body while a Capability Sample is judged (ADR 0192,
 *  Decision 6): ONE Capability on ONE side, in place of the whole registry —
 *  the question as a labelled checkbox, its full words for that side (never truncated, never behind a tooltip) and its example card. The
 *  other side is not shown, so it cannot be ticked by accident; the editor
 *  keeps what it was. */
export default function CardProfileSampleFocus({
    question,
    side,
    checked,
    onToggle,
    disabled,
    cardName,
    related,
}: CardProfileSampleFocusProps) {
    const { id, text, example, row } = question;
    return (
        <Panel
            density="compact"
            data-sample-focus={id}
            className="flex flex-col gap-3 px-4 py-3"
        >
            <label className="flex items-center gap-3 text-base font-semibold text-text">
                <Checkbox
                    checked={checked}
                    disabled={disabled}
                    aria-label={`${SIDE_HEADING[side]} ${id} for ${cardName}`}
                    onCheckedChange={onToggle}
                />
                <span>
                    {SIDE_HEADING[side]} <span className="font-mono">{id}</span>
                </span>
            </label>
            {text !== "" && (
                <p className="text-sm leading-snug text-text">{text}</p>
            )}
            {example && (
                <p className="text-sm text-text-muted">
                    Example: <span className="text-text">{example}</span>
                </p>
            )}
            {row !== null && side !== "hate" && (
                <div className="flex items-center gap-2 text-sm text-text-muted">
                    <span>Others on this side</span>
                    <CardProfileRelatedCards
                        cards={related}
                        field={side}
                        label={`${SIDE_HEADING[side]} ${id}`}
                    />
                </div>
            )}
        </Panel>
    );
}
