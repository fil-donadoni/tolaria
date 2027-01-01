// PROTOTYPE (issue #15260) variant C: with ONE optional cost the card stands
// alone and the two answers ARE the choice; with more, one list beside it.
import CardImage from "~/components/cards/card-image";
import { Panel } from "~/components/ui/panel";
import { formatOracleText } from "~/lib/oracle-text";
import CostControl from "./cost-control";
import { isPaid, type CostLine } from "./cost-line";

export default function CostsCCard({
    lines,
    art,
    notice,
}: {
    /** Empty when the answers carry the one cost. */
    lines: CostLine[];
    art?: string;
    notice?: React.ReactNode;
}) {
    const alone = lines.length === 0;
    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-4 px-3 sm:flex-row sm:gap-8">
            {art && (
                <div
                    className={`relative aspect-[5/7] shrink-0 ${alone ? "h-[min(26rem,50dvh)]" : "h-[min(22rem,26dvh)] sm:h-[min(22rem,50dvh)]"}`}
                >
                    <CardImage card={{ id: art }} sizes="320px" />
                </div>
            )}
            {(!alone || notice) && (
                <Panel
                    density="comfortable"
                    className="w-full sm:flex-1 short-viewport:py-1"
                >
                    {lines.map((l) => (
                        <label
                            key={l.key}
                            className="block border-b border-[var(--hairline)] py-3 last:border-b-0 short-viewport:py-1.5"
                        >
                            <span className="flex min-h-11 items-center gap-4">
                                <span
                                    className={`flex-1 type-panel-title ${isPaid(l) ? "text-parchment" : "text-text-muted"}`}
                                >
                                    {formatOracleText(l.label)}
                                    {l.effect && (
                                        <span className="block font-sans type-body text-text-muted">
                                            {formatOracleText(l.effect)}
                                        </span>
                                    )}
                                </span>
                                <span
                                    className={
                                        l.kind === "count"
                                            ? "w-36 shrink-0"
                                            : "flex"
                                    }
                                >
                                    <CostControl line={l} />
                                </span>
                            </span>
                            {l.note && (
                                <span className="type-secondary text-text-muted">
                                    {l.note}
                                </span>
                            )}
                            {l.extra}
                        </label>
                    ))}
                    {notice}
                </Panel>
            )}
        </div>
    );
}
