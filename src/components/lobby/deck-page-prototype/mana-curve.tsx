// PROTOTYPE — throwaway. The chosen curve, desktop and phone. On a phone Piles
// jumps to the section tapped; everywhere else a tap spotlights the cards.
import CurveBlocks from "./curve-blocks";
import CurveRows from "./curve-rows";
import CurveSlim from "./curve-slim";
import { curveColumns } from "./curve-columns";
import type { CurveProps } from "./curve-shared";

export type CurveKind = "1" | "2" | "3";

export default function ManaCurve({
    kind,
    phone,
    aligned,
    inline,
    ...props
}: CurveProps & {
    kind: CurveKind;
    phone: boolean;
    /** Curve 1 over Piles: share the piles' columns. */
    aligned: boolean;
    inline: boolean;
}) {
    if (kind === "3") return <CurveRows {...props} />;
    if (kind === "2")
        return <CurveBlocks {...props} height={phone ? 88 : 140} />;
    return (
        <CurveSlim
            {...props}
            height={phone ? 72 : 120}
            columns={
                aligned && !phone
                    ? curveColumns(props.model, inline)
                    : undefined
            }
            first={aligned && inline ? 2 : 1}
        />
    );
}
