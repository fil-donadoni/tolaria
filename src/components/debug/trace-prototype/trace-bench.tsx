// PROTOTYPE (throwaway, issue #15005) — `/admin/design-system?trace=2`: the
// box as it would be, and beside it the four drawings of the open decision.
import { useState } from "react";
import { Panel } from "~/components/ui/panel";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import GapScale from "./gap-scales";
import { TRACE_SAMPLES } from "./trace-samples";
import TraceSwitcher from "./trace-switcher";
import { TRACE_VARIANTS, useTraceVariant } from "./trace-variant";
import VariantC, { gapPointsOf } from "./variant-c";

export default function TraceBench() {
    const current = useTraceVariant();
    const [open, setOpen] = useState(TRACE_SAMPLES.at(-1)!);
    const points = gapPointsOf(open);
    return (
        <div className="flex flex-1 flex-wrap items-start gap-6 bg-surface-base p-5 pb-20 text-text">
            <SurfaceReadyMarker />
            <div className="flex w-[446px] max-w-full flex-col gap-2">
                <h2 className="type-section-title">The box</h2>
                <Panel density="compact" className="px-3 py-2">
                    <VariantC records={TRACE_SAMPLES} onOpen={setOpen} />
                </Panel>
            </div>
            <div className="flex min-w-0 flex-1 basis-[440px] flex-col gap-2">
                <h2 className="type-section-title">
                    The same decision, four ways
                </h2>
                {points.length === 0 && (
                    <p className="type-secondary text-text-muted">
                        No ranking on this decision: open another on the left.
                    </p>
                )}
                <div className="grid gap-4 lg:grid-cols-2">
                    {points.length > 0 &&
                        TRACE_VARIANTS.map((v) => (
                            <Panel
                                key={v.key}
                                density="compact"
                                className={`type-secondary flex flex-col gap-3 px-4 py-3 ${v.key === current ? "outline-2 outline-accent" : ""}`}
                            >
                                <h3 className="type-label text-text-muted">
                                    {v.label}
                                </h3>
                                <GapScale points={points} variant={v.key} />
                            </Panel>
                        ))}
                </div>
            </div>
            <TraceSwitcher />
        </div>
    );
}
