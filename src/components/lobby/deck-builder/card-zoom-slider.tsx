import { ZOOM_STEP } from "./useCardZoom";
import { Slider } from "~/components/ui/slider";
import { ControlTooltip } from "~/components/ui/control-tooltip";

interface CardZoomSliderProps {
    value: number;
    min: number;
    max: number;
    onChange: (value: number) => void;
    /** Accessible label, e.g. "Maindeck card size". */
    label: string;
}

/** MTGO-style card-size control: a small-card glyph, a range slider, a
 *  large-card glyph. Drives a per-zone zoom multiplier. */
export default function CardZoomSlider({
    value,
    min,
    max,
    onChange,
    label,
}: CardZoomSliderProps) {
    return (
        <ControlTooltip
            label={label}
            trigger={
                <div className="flex items-center gap-1.5 text-text-muted">
                    <span className="type-secondary leading-none" aria-hidden>
                        ▪
                    </span>
                    <Slider
                        min={min}
                        max={max}
                        step={ZOOM_STEP}
                        value={value}
                        aria-label={label}
                        onValueChange={(next) => onChange(next as number)}
                        className="w-24"
                    />
                    <span className="text-sm leading-none" aria-hidden>
                        ▪
                    </span>
                </div>
            }
        />
    );
}
