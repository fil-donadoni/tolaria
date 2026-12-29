// PROTOTYPE — throwaway. Curve 1b, "Ivory": the bars say one thing, how many
// cards, in the design system's own ivory. The colours are read beside them.
import { CurveColumns, type CurveProps } from "./curve-shared";

export default function CurveIvory({ height, ...props }: CurveProps) {
    return (
        <CurveColumns {...props}>
            {(b) => (
                <span
                    className="w-7 rounded-t-sm bg-accent md:w-8"
                    style={{ height: (b.count / props.model.max) * height }}
                />
            )}
        </CurveColumns>
    );
}
