// PROTOTYPE — throwaway. "Piles": Sideboarding's cascades, one per mana value,
// then Lands and Sideboard. Phone: a card grid under the sticky curve.
import ColumnHeader from "./column-header";
import DeckCardTile, { PEEK_PX } from "./deck-card-tile";
import { total, type Focus, type Row, type ViewProps } from "./deck-model";
import { LANDS, pileId, SIDE } from "./curve-focus";
import type { CardReader } from "./use-card-reader";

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
        <section id={id} className="scroll-mt-32 pt-4">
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

export default function PilesView({ model, focus, reader }: ViewProps) {
    const pile = { reader, focus };
    const loose = [
        ...model.buckets.map((b) => ({
            title: `Mana value ${b.label}`,
            rows: b.rows,
        })),
        { title: "Lands", rows: model.lands },
        { title: "Sideboard", rows: model.side },
    ].filter((g) => g.rows.length > 0);
    return (
        <>
            <div className="hidden grid-cols-[repeat(auto-fill,minmax(10rem,11.25rem))] gap-x-5 gap-y-6 md:grid">
                {loose.map((g) => (
                    <div key={g.title}>
                        <ColumnHeader title={g.title} count={total(g.rows)} />
                        <Pile rows={g.rows} {...pile} />
                    </div>
                ))}
            </div>
            <div className="md:hidden">
                {model.buckets.map((b) => (
                    <PhoneSection
                        key={b.index}
                        id={pileId(b.index)}
                        title={`Mana value ${b.label}`}
                        rows={b.rows}
                        {...pile}
                    />
                ))}
                <PhoneSection
                    id={pileId(LANDS)}
                    title="Lands"
                    rows={model.lands}
                    {...pile}
                />
                <PhoneSection
                    id={pileId(SIDE)}
                    title="Sideboard"
                    rows={model.side}
                    {...pile}
                />
            </div>
        </>
    );
}
