// PROTOTYPE B — "Decklist and reader": a dense text list, and a fixed rail
// with the hovered card and a horizontal curve that filters the list.
import { useState } from "react";
import DeckDetailMeta from "~/components/lobby/deck-detail-meta";
import FeaturedDeckArt from "~/components/lobby/featured-deck-art";
import CardTile from "~/components/cards/card-tile";
import PageContainer from "~/components/ui/page-container";
import { Button } from "~/components/ui/button";
import { Panel } from "~/components/ui/panel";
import { formatOracleText } from "~/lib/oracle-text";
import { cn } from "~/lib/utils";
import {
    total,
    TYPE_PLURAL,
    type DeckModel,
    type Row,
    type VariantProps,
} from "./deck-model";
import { Illegal, ManaBalance } from "./proto-bits";
import { useCardReader, type CardReader } from "./use-card-reader";

function SideCurve({
    model,
    lit,
    selected,
    onSelect,
}: {
    model: DeckModel;
    /** Bucket of the hovered card. */
    lit: number | null;
    selected: number | null;
    onSelect: (bucket: number | null) => void;
}) {
    return (
        <div>
            <div className="mb-1 flex items-center justify-between">
                <h2 className="type-panel-title text-parchment">Mana curve</h2>
                <span className="type-secondary text-text-muted">
                    avg {model.average.toFixed(2)}
                </span>
            </div>
            <div className="flex flex-col">
                {model.buckets.map((b) => {
                    const creatures = total(
                        b.rows.filter((r) => r.type === "Creature")
                    );
                    const on = selected === b.index || lit === b.index;
                    if (b.count === 0)
                        return (
                            <div
                                key={b.index}
                                className="flex h-6 items-center gap-2 px-1 text-xs font-semibold text-text-disabled tabular-nums"
                            >
                                <span className="w-5 text-right">
                                    {b.label}
                                </span>
                                <span className="h-3 flex-1 border-l border-border-strong" />
                            </div>
                        );
                    return (
                        <Button
                            key={b.index}
                            variant="ghost"
                            size="regular"
                            aria-pressed={selected === b.index}
                            aria-label={`Mana value ${b.label}: ${creatures} creatures, ${b.count - creatures} other spells`}
                            onClick={() =>
                                onSelect(selected === b.index ? null : b.index)
                            }
                            className={cn(
                                "w-full justify-start gap-2 px-1 tabular-nums",
                                on && "bg-accent-soft text-parchment"
                            )}
                        >
                            <span className="w-5 text-right">{b.label}</span>
                            <span className="flex h-3 flex-1 gap-[2px] border-l border-border-strong">
                                {creatures > 0 && (
                                    <span
                                        className="h-full bg-accent"
                                        style={{
                                            width: `${(creatures / model.max) * 100}%`,
                                        }}
                                    />
                                )}
                                {b.count > creatures && (
                                    <span
                                        className="h-full rounded-r-sm bg-secondary-accent"
                                        style={{
                                            width: `${((b.count - creatures) / model.max) * 100}%`,
                                        }}
                                    />
                                )}
                            </span>
                            <span className="w-5 text-right">
                                {b.count || ""}
                            </span>
                        </Button>
                    );
                })}
            </div>
            <div className="mt-2 flex gap-4 type-secondary text-text-muted">
                <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-round bg-accent" />
                    Creatures
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="size-2 rounded-round bg-secondary-accent" />
                    Other spells
                </span>
            </div>
        </div>
    );
}

function ListRow({
    row,
    reader,
    dimmed,
}: {
    row: Row;
    reader: CardReader;
    dimmed: boolean;
}) {
    return (
        <li {...reader.hoverProps(row.cardId)}>
            <Button
                variant="ghost"
                size="regular"
                onClick={() => reader.inspect(row.cardId)}
                className={cn(
                    "relative h-9 w-full justify-start gap-3 overflow-hidden px-2 max-md:h-11",
                    reader.hovered === row.cardId &&
                        "bg-accent-soft text-parchment",
                    dimmed && "opacity-25"
                )}
            >
                <span
                    aria-hidden
                    className="absolute inset-y-0 right-0 w-2/5 opacity-35 [mask-image:linear-gradient(to_right,transparent,black)]"
                >
                    <FeaturedDeckArt
                        featuredCardId={row.cardId}
                        className="size-full"
                        objectPosition="object-[50%_30%]"
                    />
                </span>
                <span className="relative w-5 text-right text-text-muted tabular-nums">
                    {row.count}
                </span>
                <span className="relative min-w-0 flex-1 truncate text-left type-body text-text">
                    {row.name}
                </span>
                <span className="relative type-body">
                    {formatOracleText(row.cost)}
                </span>
            </Button>
        </li>
    );
}

export default function VariantB({
    deck,
    model,
    onBack,
    actions,
}: VariantProps) {
    const reader = useCardReader({
        order: [...model.byType.flatMap((g) => g.rows), ...model.side],
        floating: false,
    });
    const [bucket, setBucket] = useState<number | null>(null);
    // The rail keeps the last card read instead of blinking back to a default.
    const [last, setLast] = useState<string | null>(null);
    if (reader.hovered && reader.hovered !== last) setLast(reader.hovered);
    const shown =
        reader.hovered ?? last ?? deck.featuredCardId ?? model.main[0]?.cardId;
    const hoveredRow = model.main.find((r) => r.cardId === reader.hovered);
    const lit = hoveredRow && !hoveredRow.isLand ? hoveredRow.bucket : null;
    const dim = (r: Row) =>
        bucket !== null && (r.isLand || r.bucket !== bucket);
    const groups = [
        ...model.byType.map((g) => ({
            title: TYPE_PLURAL[g.type],
            rows: g.rows,
        })),
        ...(model.side.length
            ? [{ title: "Sideboard", rows: model.side }]
            : []),
    ];
    const curve = (
        <SideCurve
            model={model}
            lit={lit}
            selected={bucket}
            onSelect={setBucket}
        />
    );

    return (
        <PageContainer
            title={deck.name}
            back={{ label: "Back", onBack }}
            subtitle={<DeckDetailMeta deck={deck} provenance="" />}
            actions={actions}
        >
            <Illegal deck={deck} />
            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem] lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8">
                <Panel density="compact" className="md:hidden">
                    {curve}
                </Panel>
                <div className="gap-8 lg:columns-2">
                    {groups.map((g) => (
                        <section
                            key={g.title}
                            className="mb-6 break-inside-avoid"
                        >
                            <h2 className="mb-1 flex items-baseline justify-between border-b border-border-subtle pb-1 type-panel-title text-parchment">
                                {g.title}
                                <span className="type-secondary text-text-muted">
                                    {total(g.rows)}
                                </span>
                            </h2>
                            <ul>
                                {g.rows.map((r) => (
                                    <ListRow
                                        key={r.cardId}
                                        row={r}
                                        reader={reader}
                                        dimmed={dim(r)}
                                    />
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
                <aside className="hidden md:block">
                    <div className="sticky top-4 flex flex-col gap-4">
                        {shown && (
                            <div className="mx-auto w-full max-w-64 short-viewport:hidden">
                                <CardTile
                                    key={shown}
                                    cardId={shown}
                                    size="large"
                                    context="preview"
                                    fill
                                    ariaLabel="Read this card"
                                    onClick={() => reader.inspect(shown)}
                                />
                            </div>
                        )}
                        <Panel density="compact">{curve}</Panel>
                    </div>
                </aside>
            </div>
            <section className="max-w-xl">
                <h2 className="mb-2 type-panel-title text-parchment">Mana</h2>
                <ManaBalance model={model} />
            </section>
            {reader.layer}
        </PageContainer>
    );
}
