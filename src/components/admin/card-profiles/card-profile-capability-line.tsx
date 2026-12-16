import { Checkbox } from "~/components/ui/checkbox";
import type { ScopeCardProfile } from "~/hooks/useCardProfiles";
import {
    CAPABILITY_SIDES,
    meetingSide,
    type CapabilityRow,
    type CapabilitySide,
} from "@convex/cards/capabilityRegistry";
import CardProfileHelpTip from "./card-profile-help-tip";
import CardProfileRelatedCards from "./card-profile-related-cards";
import { descriptionHalves } from "./card-profiles-model";
import { ControlTooltip } from "~/components/ui/control-tooltip";

const SIDE_LABEL: Record<CapabilitySide, string> = {
    enabler: "Enabler",
    payoff: "Payoff",
};

interface CardProfileCapabilityLineProps {
    row: CapabilityRow;
    enabler: boolean;
    payoff: boolean;
    onToggleEnabler: () => void;
    onTogglePayoff: () => void;
    disabled: boolean;
    cardName: string;
    /** Scope cards on the row's enabler side, and those on its payoff side. */
    enablers: readonly ScopeCardProfile[];
    payoffs: readonly ScopeCardProfile[];
}

/** One Capability line of the focus dialog (issue #8904): enabler and
 *  payoff toggles · id · the row's one-line `gloss.enabler` · `?`
 *  (ENABLER / PAYOFF, each with its example card) · related cards — its
 *  enablers, then its payoffs. A DERIVED row (`bound`, a mana-value ceiling
 *  over its base capability) is never set by hand on the side that meets it
 *  (`meetingSide`): that slot says so instead of offering a toggle. Every word comes from the
 *  registry row itself. */
export default function CardProfileCapabilityLine({
    row,
    enabler,
    payoff,
    onToggleEnabler,
    onTogglePayoff,
    disabled,
    cardName,
    enablers,
    payoffs,
}: CardProfileCapabilityLineProps) {
    const derivedSide: CapabilitySide | null =
        row.bound !== null ? meetingSide(row.id) : null;
    const [enablerText, payoffText] = descriptionHalves(
        row.description,
        "ENABLER:",
        "PAYOFF:"
    );
    return (
        <div
            data-profile-line={row.id}
            className={
                "grid grid-cols-[1.25rem_1.25rem_9rem_minmax(0,1fr)_1.25rem_6.5rem] items-center gap-2 rounded-sm px-1 py-0.5 " +
                (enabler || payoff
                    ? "bg-surface-elevated/40"
                    : "hover:bg-surface-elevated/30")
            }
        >
            {CAPABILITY_SIDES.map((side) =>
                side === derivedSide ? (
                    <ControlTooltip
                        key={side}
                        label={`Derived: a card on the ${side} side of ${row.bound?.capability} with mana value ≤ ${row.bound?.maxManaValue} satisfies it — never set by hand`}
                        trigger={
                            <span
                                data-derived-capability={row.id}
                                className="inline-flex size-5 items-center justify-center font-mono text-xs text-text-muted"
                            >
                                ∂
                                <span className="sr-only">
                                    derived, never set by hand
                                </span>
                            </span>
                        }
                    />
                ) : (
                    <Checkbox
                        key={side}
                        checked={side === "enabler" ? enabler : payoff}
                        disabled={disabled}
                        aria-label={`${SIDE_LABEL[side]} ${row.id} for ${cardName}`}
                        onCheckedChange={
                            side === "enabler"
                                ? onToggleEnabler
                                : onTogglePayoff
                        }
                    />
                )
            )}
            <span className="truncate font-mono text-xs text-text">
                {row.id}
            </span>
            <span className="truncate text-xs text-text-muted">
                {row.gloss[meetingSide(row.id)]}
            </span>
            <CardProfileHelpTip
                rowId={row.id}
                first={{
                    label: "Enabler",
                    text: enablerText,
                    example: row.example.enabler ?? undefined,
                }}
                second={{
                    label: "Payoff",
                    text: payoffText,
                    example: row.example.payoff ?? undefined,
                }}
            />
            <span className="flex items-center justify-end gap-1">
                <CardProfileRelatedCards
                    cards={enablers}
                    field="enabler"
                    label={`Enablers of ${row.id}`}
                />
                <span className="h-4 w-px bg-border-subtle" />
                <CardProfileRelatedCards
                    cards={payoffs}
                    field="payoff"
                    label={`Payoffs of ${row.id}`}
                />
            </span>
        </div>
    );
}
