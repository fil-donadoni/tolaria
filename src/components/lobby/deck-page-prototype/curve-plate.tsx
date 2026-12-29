// PROTOTYPE — throwaway. Curve 1a, "Plate": the bars stand in one recessed
// plate, so the empty values read as room and not as holes. Each colour
// carries its mana symbol.
import { COLOR_BG } from "./deck-model";
import { ColorMark, CurveColumns, type CurveProps } from "./curve-shared";

const MARK = 14;

export default function CurvePlate({ height, ...props }: CurveProps) {
    const { model } = props;
    return (
        <CurveColumns {...props} className="rounded-t-md bg-surface-base">
            {(b) => (
                <span
                    className="flex w-7 flex-col-reverse gap-0.5 overflow-hidden rounded-t-sm md:w-8"
                    style={{ height: (b.count / model.max) * height }}
                >
                    {model.colors.map((c) => {
                        const n = c.perBucket[b.index];
                        if (n === 0) return null;
                        const px = (n / model.max) * height;
                        return (
                            <span
                                key={c.key}
                                className={`flex items-center justify-center ${COLOR_BG[c.key]}`}
                                style={{ flex: n }}
                            >
                                {c.key !== "M" && px >= MARK + 6 && (
                                    <ColorMark color={c.key} size={MARK} />
                                )}
                            </span>
                        );
                    })}
                </span>
            )}
        </CurveColumns>
    );
}
