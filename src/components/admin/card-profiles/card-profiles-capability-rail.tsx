import { CAPABILITY_REGISTRY } from "@convex/cards/capabilityRegistry";
import { Button } from "~/components/ui/button";
import type { ScopeCardProfile } from "~/hooks/useCardProfiles";
import { capabilityCounts, type SweepKind } from "./card-profiles-sweep-model";
import { ControlTooltip } from "~/components/ui/control-tooltip";

interface CardProfilesCapabilityRailProps {
    cards: ScopeCardProfile[] | undefined;
    onSweep: (kind: SweepKind, id: string) => void;
}

const CAPABILITY_IDS = CAPABILITY_REGISTRY.map((row) => row.id);
const DESCRIPTION = new Map(
    CAPABILITY_REGISTRY.map((row) => [row.id, row.description])
);

/** The Capabilities tab's rail body: no scope (the layer is catalogue-wide,
 *  issue #8903) — only the closed Capability vocabulary, each row with its
 *  enabler / payoff counts over the listing and one sweep per side
 *  (issue #8905). */
export default function CardProfilesCapabilityRail({
    cards,
    onSweep,
}: CardProfilesCapabilityRailProps) {
    const rows = capabilityCounts(cards ?? [], CAPABILITY_IDS);
    return (
        <div className="flex flex-col gap-1">
            <span className="text-label">Capability rows</span>
            {rows.map(({ id, enabler, payoff }) => (
                <ControlTooltip
                    key={id}
                    label={DESCRIPTION.get(id)}
                    trigger={
                        <div className="flex flex-col gap-1 rounded-sm border border-border-subtle/30 px-2 py-1.5 text-xs text-text">
                            <span className="font-mono">{id}</span>
                            <span className="flex flex-wrap items-center gap-1">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="small"
                                    aria-label={`Sweep Enabler ${id}`}
                                    onClick={() => onSweep("enabler", id)}
                                >
                                    {enabler} enable
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="small"
                                    aria-label={`Sweep Payoff ${id}`}
                                    onClick={() => onSweep("payoff", id)}
                                >
                                    {payoff} pay off
                                </Button>
                            </span>
                        </div>
                    }
                />
            ))}
        </div>
    );
}
