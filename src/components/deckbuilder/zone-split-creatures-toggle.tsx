import { Switch } from "~/components/ui/switch";

export interface ZoneSplitCreaturesToggleProps {
    on: boolean;
    onChange: (on: boolean) => void;
    /** The zone's displayed name, to keep the two toggles distinguishable. */
    zoneLabel: string;
}

/**
 * "Split creatures" layout switch (PRD #5384, issue #5399) — creatures above a
 * straight divider, non-creatures below, in the same columns. A layout option,
 * distinct from the All / Creatures / Non-creatures filter.
 */
export default function ZoneSplitCreaturesToggle({
    on,
    onChange,
    zoneLabel,
}: ZoneSplitCreaturesToggleProps) {
    return (
        <span className="inline-flex min-h-[var(--touch-min)] items-center gap-2 text-xs text-text">
            <Switch
                aria-label={`${zoneLabel} split creatures`}
                checked={on}
                onCheckedChange={(checked) => onChange(checked)}
            />
            {/* The visible words toggle too. Not a `<label>`: it would name
                the switch "Split creatures" and drop the zone. */}
            <span
                aria-hidden
                className="cursor-pointer"
                onClick={() => onChange(!on)}
            >
                Split creatures
            </span>
        </span>
    );
}
