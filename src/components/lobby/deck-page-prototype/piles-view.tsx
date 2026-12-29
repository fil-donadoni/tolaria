// PROTOTYPE — throwaway. "Piles": Sideboarding's cascades, one per mana value,
// under the bar that counts them. Phone: a sticky curve over a card grid.
import { useState } from "react";
import ColumnHeader from "./column-header";
import DeckCardTile, { PEEK_PX } from "./deck-card-tile";
import { total, type Focus, type Row, type ViewProps } from "./deck-model";
import { curveColumns } from "./curve-columns";
import PhoneCurve, { LANDS } from "./phone-curve";
import type { CardReader } from "./use-card-reader";

const SIDE = 100;

interface PileProps {
    rows: Row[];
    reader: CardReader;
    focus: Focus | null;
}
const dim = (focus: Focus | null, r: Row) =>
    !!focus && !focus.ids.has(r.cardId);

function Pile({ rows, reader, focus }: PileProps) {
    return (
        <ol className="flex flex-col">
            {rows.map((r, i) => (
                <li
                    key={r.cardId}
                    style={{
                        height: i < rows.length - 1 ? PEEK_PX : undefined,
                    }}
                >
                    <DeckCardTile
                        row={r}
                        reader={reader}
                        dimmed={dim(focus, r)}
                    />
                </li>
            ))}
        </ol>
    );
}

function PhoneSection({
    id,
    title,
    rows,
    reader,
    focus,
}: PileProps & { id: string; title: string }) {
    if (rows.length === 0) return null;
    return (
        <section id={id} className="scroll-mt-36 pt-4">
            <ColumnHeader title={title} count={total(rows)} />
            <div className="grid grid-cols-3 gap-x-5 gap-y-3 pr-2">
                {rows.map((r) => (
                    <DeckCardTile
                        key={r.cardId}
                        row={r}
                        reader={reader}
                        dimmed={dim(focus, r)}
                    />
                ))}
            </div>
        </section>
    );
}

/** A long pile in two halves, as Sideboarding splits its Sideboard. */
function SplitPile({ title, rows, ...rest }: PileProps & { title: string }) {
    const half = Math.ceil(rows.length / 2);
    return (
        <div className="col-span-2">
            <ColumnHeader title={title} count={total(rows)} />
            <div className="grid grid-cols-2 gap-x-5">
                <Pile rows={rows.slice(0, half)} {...rest} />
                <Pile rows={rows.slice(half)} {...rest} />
            </div>
        </div>
    );
}

export default function PilesView({
    model,
    focus,
    reader,
    inline,
}: ViewProps & { inline: boolean }) {
    const [active, setActive] = useState<number | null>(null);
    const jump = (i: number) => {
        setActive(i);
        document
            .getElementById(`pile-${i}`)
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const pile = { reader, focus };
    return (
        <>
            <div
                className="hidden gap-x-5 md:grid"
                style={curveColumns(model, inline)}
            >
                {inline && (
                    <div>
                        <ColumnHeader title="Lands" count={model.landCount} />
                        <Pile rows={model.lands} {...pile} />
                    </div>
                )}
                {model.buckets.map((b) => (
                    <div
                        key={b.index}
                        className={inline ? "pt-[1.375rem]" : undefined}
                    >
                        <Pile rows={b.rows} {...pile} />
                    </div>
                ))}
                {inline && model.side.length > 0 && (
                    <div className="-ml-2.5 border-l border-border-subtle/40 pl-2.5">
                        <ColumnHeader
                            title="Sideboard"
                            count={total(model.side)}
                        />
                        <Pile rows={model.side} {...pile} />
                    </div>
                )}
            </div>

            {!inline && (
                <div className="hidden grid-cols-[repeat(4,minmax(0,11.25rem))] gap-x-5 border-t border-border-subtle/40 pt-4 md:grid">
                    <SplitPile title="Lands" rows={model.lands} {...pile} />
                    {model.side.length > 0 && (
                        <SplitPile
                            title="Sideboard"
                            rows={model.side}
                            {...pile}
                        />
                    )}
                </div>
            )}

            <div className="md:hidden">
                <PhoneCurve model={model} active={active} onPick={jump} />
                {model.buckets.map((b) => (
                    <PhoneSection
                        key={b.index}
                        id={`pile-${b.index}`}
                        title={`Mana value ${b.label}`}
                        rows={b.rows}
                        {...pile}
                    />
                ))}
                <PhoneSection
                    id={`pile-${LANDS}`}
                    title="Lands"
                    rows={model.lands}
                    {...pile}
                />
                <PhoneSection
                    id={`pile-${SIDE}`}
                    title="Sideboard"
                    rows={model.side}
                    {...pile}
                />
            </div>
        </>
    );
}
