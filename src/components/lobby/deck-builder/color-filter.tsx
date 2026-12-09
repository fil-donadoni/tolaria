import { cn } from "~/lib/utils";
import SegmentedControl from "~/components/ui/segmented-control";
import ManaSymbol from "../../cards/mana-symbol";
import type { ColorMode } from "./useCardSearch";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";

const COLORS = ["W", "U", "B", "R", "G"] as const;

interface ColorFilterProps {
    selectedColors: string[];
    includeColorless: boolean;
    mode: ColorMode;
    onToggleColor: (color: string) => void;
    onToggleColorless: () => void;
    onChangeMode: (mode: ColorMode) => void;
}

const MODE_OPTIONS: readonly { value: ColorMode; label: string }[] = [
    { value: "include-any", label: "At least one" },
    { value: "include-all", label: "All of these" },
    { value: "at-most", label: "At most these" },
];

export default function ColorFilter({
    selectedColors,
    includeColorless,
    mode,
    onToggleColor,
    onToggleColorless,
    onChangeMode,
}: ColorFilterProps) {
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1">
                {COLORS.map((c) => {
                    const active = selectedColors.includes(c);
                    return (
                        <Button
                            key={c}
                            type="button"
                            variant="ghost"
                            size="icon-large"
                            onClick={() => onToggleColor(c)}
                            className={cn(
                                "text-lg text-text",
                                active
                                    ? "filter-chip-active"
                                    : "filter-chip-inactive"
                            )}
                            aria-pressed={active}
                            aria-label={`Color ${c}`}
                        >
                            <ManaSymbol symbol={c} />
                        </Button>
                    );
                })}
                <ControlTooltip
                    label="Colorless"
                    trigger={
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-large"
                            onClick={onToggleColorless}
                            className={cn(
                                "text-lg text-text",
                                includeColorless
                                    ? "filter-chip-active"
                                    : "filter-chip-inactive"
                            )}
                            aria-pressed={includeColorless}
                            aria-label="Colorless"
                        >
                            <ManaSymbol symbol="C" />
                        </Button>
                    }
                />
            </div>

            <SegmentedControl
                options={MODE_OPTIONS}
                value={mode}
                onChange={onChangeMode}
                ariaLabel="Color match mode"
                className="flex flex-wrap self-start type-secondary"
            />
        </div>
    );
}
