// PROTOTYPE — throwaway. Curve 1c, "Symbols": every card is its own mana
// symbol, stacked two by two. No legend to learn, nothing told by hue alone.
import { ColorMark, CurveColumns, type CurveProps } from "./curve-shared";

const GAP = 2;

export default function CurveSymbols({ height, ...props }: CurveProps) {
    const { model } = props;
    const rows = Math.ceil(model.max / 2);
    const size = Math.min(17, Math.floor(height / rows) - GAP);
    return (
        <CurveColumns {...props}>
            {(b) => (
                <span
                    className="mb-1 flex flex-wrap-reverse content-start"
                    style={{ gap: GAP, width: size * 2 + GAP }}
                >
                    {model.colors.flatMap((c) =>
                        Array.from({ length: c.perBucket[b.index] }, (_, i) => (
                            <ColorMark
                                key={`${c.key}${i}`}
                                color={c.key}
                                size={size}
                            />
                        ))
                    )}
                </span>
            )}
        </CurveColumns>
    );
}
