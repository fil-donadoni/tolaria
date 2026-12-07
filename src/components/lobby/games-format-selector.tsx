// Bo1/Bo3 games format selector (PRD #387). A small segmented control shown
// near deck selection in the lobby; the chosen value flows into Match creation
// as `bestOf` for every start action (Solo, vs-AI, 2-player). Persisted by the
// lobby.

import type { GamesFormat } from "~/lib/session";
import SegmentedControl from "~/components/ui/segmented-control";

const OPTIONS: { value: GamesFormat; label: string }[] = [
    { value: 1, label: "Bo1" },
    { value: 3, label: "Bo3" },
];

export default function GamesFormatSelector({
    value,
    onChange,
    disabled = false,
}: {
    value: GamesFormat;
    onChange: (format: GamesFormat) => void;
    disabled?: boolean;
}) {
    return (
        <div className="flex flex-col gap-1">
            <span className="type-label font-semibold text-text-muted">
                Games Format
            </span>
            <SegmentedControl
                ariaLabel="Games Format"
                className="self-start"
                disabled={disabled}
                options={OPTIONS.map((opt) => ({
                    value: String(opt.value),
                    label: opt.label,
                }))}
                value={String(value)}
                onChange={(next) => onChange(Number(next) as GamesFormat)}
            />
        </div>
    );
}
