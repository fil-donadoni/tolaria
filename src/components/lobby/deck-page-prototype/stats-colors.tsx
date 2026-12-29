// PROTOTYPE — throwaway. What the deck asks for, colour by colour, against
// what it can make. Both bars are shares, so a gap between them is the reading.
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import {
    COLOR_NAME,
    focusOf,
    total,
    type DeckModel,
    type Focus,
    type SetFocus,
} from "./deck-model";

function Share({
    label,
    share,
    detail,
    fill,
}: {
    label: string;
    share: number;
    detail: string;
    fill: string;
}) {
    return (
        <span className="grid w-full grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-center gap-x-2 text-left">
            <span className="type-secondary text-text-muted">{label}</span>
            <span className="h-2.5 bg-surface-elevated">
                <span
                    className={`block h-full rounded-r-sm ${fill}`}
                    style={{ width: `${share * 100}%` }}
                />
            </span>
            <span className="text-right type-body font-semibold text-parchment tabular-nums">
                {Math.round(share * 100)}%
            </span>
            <span className="col-start-2 col-end-4 type-secondary font-normal text-text-muted">
                {detail}
            </span>
        </span>
    );
}

export default function StatsColors({
    model,
    focus,
    onFocus,
}: {
    model: DeckModel;
    focus: Focus | null;
    onFocus: SetFocus;
}) {
    const pips = model.mana.reduce((n, m) => n + m.pips, 0) || 1;
    const sources = model.mana.reduce((n, m) => n + m.sources, 0) || 1;
    return (
        <div className="grid gap-x-6 gap-y-4 sm:max-xl:grid-cols-2">
            {model.mana.map((m) => {
                const asks = `${COLOR_NAME[m.color]} cost`;
                const makes = `${COLOR_NAME[m.color]} sources`;
                return (
                    <div key={m.color} className="flex items-start gap-2">
                        <ManaSymbol
                            symbol={m.color}
                            className="mt-1.5 size-7 shrink-0"
                        />
                        <div className="flex min-w-0 flex-1 flex-col">
                            <Button
                                variant="ghost"
                                size="regular"
                                aria-pressed={focus?.title === asks}
                                onClick={() => onFocus(focusOf(asks, m.asking))}
                                className="w-full"
                            >
                                <Share
                                    label="Cost"
                                    share={m.pips / pips}
                                    detail={`${m.pips} symbols on ${total(m.asking)} cards`}
                                    fill="bg-accent"
                                />
                            </Button>
                            <Button
                                variant="ghost"
                                size="regular"
                                aria-pressed={focus?.title === makes}
                                onClick={() =>
                                    onFocus(focusOf(makes, m.making))
                                }
                                className="w-full"
                            >
                                <Share
                                    label="Production"
                                    share={m.sources / sources}
                                    detail={`${m.sources} sources`}
                                    fill="bg-secondary-accent"
                                />
                            </Button>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
