// PROTOTYPE (issue #15260) variant A: the card, then one tile per cost.
import CardImage from "~/components/cards/card-image";
import { Panel } from "~/components/ui/panel";
import { formatOracleText } from "~/lib/oracle-text";
import CostControl from "./cost-control";
import { isPaid, stateText, type CostLine } from "./cost-line";

export default function CostsATiles({
    lines,
    art,
    notice,
}: {
    lines: CostLine[];
    art?: string;
    notice?: React.ReactNode;
}) {
    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-4 px-3">
            <div className="flex w-full items-center justify-center gap-6 max-sm:flex-col max-sm:gap-4">
                {art && (
                    <div className="relative aspect-[5/7] w-56 shrink-0 max-sm:w-32 short-viewport:w-32">
                        <CardImage card={{ id: art }} sizes="240px" />
                    </div>
                )}
                <div className="grid w-full max-w-md grid-cols-2 gap-3 sm:flex sm:w-auto sm:max-w-none sm:flex-wrap short-viewport:flex-nowrap">
                    {lines.map((l) => (
                        <label
                            key={l.key}
                            className={`flex ${lines.length === 1 ? "max-sm:col-span-2" : ""} ${l.kind === "toggle" ? "cursor-pointer" : ""}`}
                        >
                            <Panel
                                density="comfortable"
                                className={`flex w-full flex-col items-center justify-between gap-4 text-center sm:min-h-44 sm:w-44 short-viewport:min-h-0 short-viewport:w-36 short-viewport:gap-2 ${isPaid(l) ? "border-accent bg-accent-soft" : ""}`}
                            >
                                <span className="type-panel-title text-parchment">
                                    {formatOracleText(l.label)}
                                </span>
                                <CostControl line={l} />
                                <span
                                    className={`type-secondary ${isPaid(l) ? "text-parchment" : "text-text-muted"}`}
                                >
                                    {stateText(l)}
                                </span>
                            </Panel>
                        </label>
                    ))}
                </div>
            </div>
            {lines.map((l) => l.extra)}
            {lines
                .filter((l) => l.note)
                .map((l) => (
                    <p key={l.key} className="type-secondary text-text-muted">
                        {l.note}
                    </p>
                ))}
            {notice}
        </div>
    );
}
