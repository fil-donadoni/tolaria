// PROTOTYPE (issue #15260) variant B: one wide row per cost, control on the
// right. The card is in the side column.
import { Panel } from "~/components/ui/panel";
import { formatOracleText } from "~/lib/oracle-text";
import CostControl from "./cost-control";
import { isPaid, stateText, type CostLine } from "./cost-line";

export default function CostsBRows({
    lines,
    notice,
}: {
    lines: CostLine[];
    notice?: React.ReactNode;
}) {
    return (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-3 short-viewport:gap-2">
            {lines.map((l) => (
                <label
                    key={l.key}
                    className={l.kind === "toggle" ? "cursor-pointer" : ""}
                >
                    <Panel
                        density="comfortable"
                        className={`short-viewport:py-2 ${isPaid(l) ? "border-accent bg-accent-soft" : ""}`}
                    >
                        <div className="flex items-center gap-4">
                            <div className="min-w-0 flex-1">
                                <p className="type-section-title text-parchment">
                                    {formatOracleText(l.label)}
                                </p>
                                <p
                                    className={`type-body ${isPaid(l) ? "text-parchment" : "text-text-muted"}`}
                                >
                                    {stateText(l)}
                                </p>
                            </div>
                            <div
                                className={
                                    l.kind === "count" ? "w-36 shrink-0" : ""
                                }
                            >
                                <CostControl line={l} />
                            </div>
                        </div>
                        {l.note && (
                            <p className="type-secondary text-text-muted">
                                {l.note}
                            </p>
                        )}
                        {l.extra}
                    </Panel>
                </label>
            ))}
            {notice}
        </div>
    );
}
