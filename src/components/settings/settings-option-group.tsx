import { useId } from "react";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";

export interface SettingsOption<T extends string> {
    value: T;
    label: string;
    description: string;
}

/**
 * Shared labeled radio group for the Settings page (issue #2595) — density,
 * motion and the preview default all share this exact shape (a legend, an
 * optional hint, and a row of mutually-exclusive options), so it is one
 * generic component rather than three near-identical button rows. Built on
 * the shared `RadioGroup` (issue #11629): the legend names the group and each
 * option's wrapping `<label>` names its radio.
 */
export default function SettingsOptionGroup<T extends string>({
    legend,
    legendVisible = true,
    hint,
    options,
    value,
    onChange,
    disabled = false,
}: {
    legend: string;
    /** `false` keeps the legend for screen readers only, when a visible
     *  Panel title already says the same thing (`sr-only`). */
    legendVisible?: boolean;
    hint?: string;
    options: readonly SettingsOption<T>[];
    value: T;
    onChange: (next: T) => void;
    disabled?: boolean;
}) {
    const legendId = useId();
    return (
        <div className="flex flex-col gap-2">
            <span
                id={legendId}
                className={
                    legendVisible
                        ? "text-sm font-semibold text-text"
                        : "sr-only"
                }
            >
                {legend}
            </span>
            {hint && <p className="text-xs text-text-muted">{hint}</p>}
            <RadioGroup
                aria-labelledby={legendId}
                value={value}
                onValueChange={(next) => onChange(next as T)}
                disabled={disabled}
                className="flex-row flex-wrap"
            >
                {options.map((option) => (
                    <label
                        key={option.value}
                        className={`flex max-w-[220px] cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm transition-colors ${
                            value === option.value
                                ? "border-accent bg-accent-soft/30 text-parchment"
                                : "border-border-subtle text-text-muted hover:text-text"
                        } ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
                    >
                        <RadioGroupItem
                            value={option.value}
                            className="mt-0.5"
                        />
                        <span className="flex flex-col">
                            <span className="font-medium">{option.label}</span>
                            <span className="text-xs">
                                {option.description}
                            </span>
                        </span>
                    </label>
                ))}
            </RadioGroup>
        </div>
    );
}
