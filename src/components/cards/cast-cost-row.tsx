import { useId, type ReactNode } from "react";
import NumberStepper from "~/components/ui/number-stepper";
import { Switch } from "~/components/ui/switch";
import { formatOracleText } from "~/lib/oracle-text";
import { symbolsToSpokenText } from "~/lib/symbol-names";

type CastCostRowProps = {
    /** The cost text, drawn verbatim so a NON-MANA leg ("Kicker — Sacrifice two
     *  lands") is legible BEFORE the caster commits (CR 702.33a, ADR 0079). */
    label: string;
    /** What paying it gives, in the card's own words. */
    effect?: string;
    /** `toggle`: paid once or not. `count`: paid any number of times (CR
     *  702.33c). `x`: the announced value of X. */
    kind: "toggle" | "count" | "x";
    /** Raw stepper text, so a half-typed value round-trips; "0"/"1" for a
     *  toggle. */
    value: string;
    onChange: (next: string) => void;
    min?: number;
    max?: number;
    autoFocus?: boolean;
    note?: string;
    /** More to choose once paid (the distinct colours of a kicked X). */
    children?: ReactNode;
};

/** One row of the cast-cost list: a cost and its control. A card with "Kicker
 *  {A} and/or {B}" has TWO, each on its own, because the two are paid
 *  independently (CR 702.33, ADR 0079). */
export default function CastCostRow({
    label,
    effect,
    kind,
    value,
    onChange,
    min,
    max,
    autoFocus,
    note,
    children,
}: CastCostRowProps) {
    const nameId = useId();
    const spoken = symbolsToSpokenText(label);
    const paid = value !== "0" && value !== "";
    const text = (
        <span
            className={`flex-1 type-panel-title ${paid ? "text-parchment" : "text-text-muted"}`}
        >
            {formatOracleText(label)}
            {effect && (
                <span className="block font-sans type-body text-text-muted">
                    {formatOracleText(effect)}
                </span>
            )}
        </span>
    );
    const line = "flex min-h-11 items-center gap-4";
    return (
        <div className="border-b border-[var(--hairline)] py-3 last:border-b-0 short-viewport:py-1.5">
            {kind === "toggle" ? (
                <label className={line}>
                    {text}
                    {/* A switch inside a label takes its name from the whole
                        label, effect included, unless told otherwise. */}
                    <span id={nameId} className="sr-only">
                        Pay {spoken}
                    </span>
                    <Switch
                        aria-labelledby={nameId}
                        checked={value !== "0"}
                        onCheckedChange={(on) => onChange(on ? "1" : "0")}
                    />
                </label>
            ) : (
                <div className={line}>
                    {text}
                    <span className="w-36 shrink-0">
                        <NumberStepper
                            aria-label={
                                kind === "x"
                                    ? "Choose X"
                                    : `Times to pay ${spoken}`
                            }
                            value={value}
                            onChange={onChange}
                            min={min}
                            max={max}
                            autoFocus={autoFocus}
                        />
                    </span>
                </div>
            )}
            {note && (
                <span className="type-secondary text-text-muted">{note}</span>
            )}
            {children}
        </div>
    );
}
