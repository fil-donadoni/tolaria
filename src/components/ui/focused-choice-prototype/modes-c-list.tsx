// PROTOTYPE (issue #15260) variant C: "choose N" modes, the card and one list.
import { Minus, Plus } from "lucide-react";
import type { ModeOption } from "@convex/cards/types";
import CardImage from "~/components/cards/card-image";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import {
    canAddModePick,
    type ModePickerConstraint,
} from "~/lib/mode-picker-constraint";
import { formatOracleText } from "~/lib/oracle-text";

const STEP = "min-w-[max(var(--control-h),40px)] px-0";

export default function ModesCList({
    modes,
    counts,
    constraint,
    onStep,
    art,
}: {
    modes: ReadonlyArray<ModeOption>;
    counts: Record<string, number>;
    constraint: ModePickerConstraint;
    onStep: (id: string, delta: number) => void;
    art?: string;
}) {
    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-4 px-3 sm:flex-row sm:gap-8">
            {art && (
                <div className="relative aspect-[5/7] h-[min(22rem,26dvh)] shrink-0 sm:h-[min(22rem,50dvh)]">
                    <CardImage card={{ id: art }} sizes="320px" />
                </div>
            )}
            <Panel
                density="comfortable"
                className="w-full sm:flex-1 short-viewport:py-1"
            >
                {modes.map((m) => {
                    const n = counts[m.id] ?? 0;
                    return (
                        <div
                            key={m.id}
                            className="flex min-h-11 items-center gap-4 border-b border-[var(--hairline)] py-3 last:border-b-0 short-viewport:py-1.5"
                        >
                            <span
                                className={`flex-1 type-body ${n > 0 ? "text-parchment" : "text-text-muted"}`}
                            >
                                {formatOracleText(m.oracleText)}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                                <Button
                                    size="large"
                                    variant="secondary"
                                    className={STEP}
                                    aria-label={`Remove ${m.label}`}
                                    disabled={n === 0}
                                    onClick={() => onStep(m.id, -1)}
                                >
                                    <Minus />
                                </Button>
                                <span
                                    className={`w-5 text-center type-panel-title tabular-nums ${n > 0 ? "text-parchment" : "text-text-muted"}`}
                                >
                                    {n}
                                </span>
                                <Button
                                    size="large"
                                    variant="secondary"
                                    className={STEP}
                                    aria-label={`Add ${m.label}`}
                                    disabled={
                                        !canAddModePick(
                                            constraint,
                                            counts,
                                            m.id
                                        )
                                    }
                                    onClick={() => onStep(m.id, 1)}
                                >
                                    <Plus />
                                </Button>
                            </span>
                        </div>
                    );
                })}
            </Panel>
        </div>
    );
}
