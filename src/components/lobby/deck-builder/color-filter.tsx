import { cn } from "~/lib/utils";
import ManaSymbol from "../../cards/mana-symbol";
import type { ColorMode } from "./useCardSearch";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";

const COLORS = ["W", "U", "B", "R", "G"] as const;

interface ColorFilterProps {
    selectedColors: string[];
    includeColorless: boolean;
    mode: ColorMode;
    onToggleColor: (color: string) => void;
    onToggleColorless: () => void;
    onChangeMode: (mode: ColorMode) => void;
}

const MODE_LABELS: Record<ColorMode, string> = {
    "include-any": "At least one",
    "include-all": "All of these",
    "at-most": "At most these",
};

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
                    title="Colorless"
                >
                    <ManaSymbol symbol="C" />
                </Button>
            </div>

            <SegmentedControl
                ariaLabel="Color match mode"
                className="flex-wrap self-start"
                options={(Object.keys(MODE_LABELS) as ColorMode[]).map((m) => ({
                    value: m,
                    label: MODE_LABELS[m],
                }))}
                value={mode}
                onChange={onChangeMode}
            />
        </div>
    );
}
