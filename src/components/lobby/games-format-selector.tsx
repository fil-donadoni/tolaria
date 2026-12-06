// Bo1/Bo3 games format selector (PRD #387). A small segmented control shown
// near deck selection in the lobby; the chosen value flows into Match creation
// as `bestOf` for every start action (Solo, vs-AI, 2-player). Persisted by the
// lobby.

import SegmentedControl from "~/components/ui/segmented-control";
import type { GamesFormat } from "~/lib/session";

const OPTIONS: readonly { value: `${GamesFormat}`; label: string }[] = [
    { value: "1", label: "Bo1" },
    { value: "3", label: "Bo3" },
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
                options={OPTIONS}
                value={`${value}`}
                onChange={(next) => onChange(Number(next) as GamesFormat)}
                disabled={disabled}
                ariaLabel="Games Format"
                className="self-start"
            />
        </div>
    );
}
