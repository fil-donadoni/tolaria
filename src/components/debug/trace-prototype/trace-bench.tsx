// PROTOTYPE (throwaway, issue #15005) — `/admin/design-system?trace=all`: the
// variants on the same five decisions, at the debug sheet's own width.
import { Panel } from "~/components/ui/panel";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import TraceRing from "./trace-ring";
import { TRACE_SAMPLES } from "./trace-samples";
import TraceSwitcher from "./trace-switcher";
import { TRACE_VARIANTS, useTraceVariant } from "./trace-variant";

export default function TraceBench() {
    const current = useTraceVariant();
    const shown = TRACE_VARIANTS.filter(
        (v) => current === "all" || v.key === current
    );
    return (
        <div className="flex flex-1 items-start gap-5 overflow-x-auto bg-surface-base p-5 pb-20 text-text">
            <SurfaceReadyMarker />
            {shown.map((v) => (
                <div
                    key={v.key}
                    className="mx-auto flex w-[446px] max-w-full shrink-0 flex-col gap-2"
                >
                    <h2 className="type-section-title">{v.label}</h2>
                    <Panel density="compact" className="px-3 py-2">
                        <TraceRing records={TRACE_SAMPLES} variant={v.key} />
                    </Panel>
                </div>
            ))}
            <TraceSwitcher withAll />
        </div>
    );
}
