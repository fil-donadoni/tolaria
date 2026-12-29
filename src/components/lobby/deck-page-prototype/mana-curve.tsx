// PROTOTYPE — throwaway. The curve and the deck's colours: one compact panel,
// two titles on one line. On a phone the curve stays stuck above the cards.
import { Panel } from "~/components/ui/panel";
import CurveColors from "./curve-colors";
import CurveIvory from "./curve-ivory";
import CurvePlate from "./curve-plate";
import type { CurveProps } from "./curve-shared";
import CurveSymbols from "./curve-symbols";

export type CurveKind = "1a" | "1b" | "1c";
const CURVE = {
    "1a": CurvePlate,
    "1b": CurveIvory,
    "1c": CurveSymbols,
} as const;

export default function ManaCurve({
    kind,
    phone,
    ...props
}: Omit<CurveProps, "height"> & { kind: CurveKind; phone: boolean }) {
    const Curve = CURVE[kind];
    const title = (
        <div className="flex h-7 items-center justify-between gap-6">
            <h2 className="type-panel-title text-parchment">Mana curve</h2>
            <span className="type-secondary text-text-muted">
                Average{" "}
                <strong className="text-parchment tabular-nums">
                    {props.model.average.toFixed(2)}
                </strong>
            </span>
        </div>
    );
    const colors = (
        <CurveColors
            model={props.model}
            bars={kind === "1b"}
            gold={kind !== "1b"}
        />
    );
    if (phone)
        return (
            <>
                {title}
                <div className="sticky top-0 z-20 -mx-4 -mt-3 bg-surface-base px-4">
                    <Curve {...props} height={72} />
                </div>
                {colors}
            </>
        );
    return (
        <Panel
            density="comfortable"
            className="flex w-fit max-w-full items-stretch gap-8"
        >
            <div className="flex w-96 flex-col gap-2">
                {title}
                <Curve {...props} height={112} />
            </div>
            <div className="border-l border-border-subtle pl-8">{colors}</div>
        </Panel>
    );
}
