// PROTOTYPE C — "Showcase": featured art, a stats band whose curve draws one
// block per card, then a gallery regrouped in place. Phone: Cards | Stats
// tabs and a Play bar under the thumb.
import { useState } from "react";
import DeckDetailMeta from "~/components/lobby/deck-detail-meta";
import FeaturedDeckArt from "~/components/lobby/featured-deck-art";
import PageContainer from "~/components/ui/page-container";
import { Panel } from "~/components/ui/panel";
import SegmentedControl from "~/components/ui/segmented-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { cn } from "~/lib/utils";
import {
    COLOR_NAME,
    COLOR_ORDER,
    total,
    TYPE_BG,
    TYPE_ORDER,
    TYPE_PLURAL,
    type DeckModel,
    type Row,
    type VariantProps,
} from "./deck-model";
import { Illegal, ManaBalance } from "./proto-bits";
import ProtoTile from "./proto-tile";
import { useCardReader, type CardReader } from "./use-card-reader";

type GroupBy = "type" | "mv" | "color";
const GROUPS: readonly { value: GroupBy; label: string }[] = [
    { value: "type", label: "Type" },
    { value: "mv", label: "Mana value" },
    { value: "color", label: "Colour" },
];

function groupRows(model: DeckModel, by: GroupBy) {
    if (by === "type")
        return model.byType.map((g) => ({
            title: TYPE_PLURAL[g.type],
            rows: g.rows,
        }));
    const spells =
        by === "mv"
            ? model.buckets.map((b) => ({
                  title: `Mana value ${b.label}`,
                  rows: b.rows,
              }))
            : COLOR_ORDER.map((c) => ({
                  title: COLOR_NAME[c],
                  rows: model.spells.filter((r) => r.color === c),
              }));
    return [...spells, { title: "Lands", rows: model.lands }].filter(
        (g) => g.rows.length > 0
    );
}

/** One block per card: the height is the count, the hue is the card type. */
function BlockCurve({
    model,
    reader,
}: {
    model: DeckModel;
    reader: CardReader;
}) {
    const types = TYPE_ORDER.filter((t) =>
        model.spells.some((r) => r.type === t)
    );
    const block = Math.max(5, Math.min(14, Math.floor(150 / model.max) - 2));
    return (
        <div className="flex flex-1 flex-col justify-end">
            <div className="grid flex-1 grid-cols-8 items-end gap-x-1.5 border-b border-border-strong sm:gap-x-2">
                {model.buckets.map((b) => (
                    <div key={b.index} className="flex flex-col items-stretch">
                        {b.count > 0 && (
                            <span className="mb-1 text-center type-body font-semibold text-parchment tabular-nums">
                                {b.count}
                            </span>
                        )}
                        <div className="flex flex-col-reverse">
                            {types.flatMap((t) =>
                                b.rows
                                    .filter((r) => r.type === t)
                                    .map((r) => (
                                        <div
                                            key={r.cardId}
                                            {...reader.hoverProps(r.cardId)}
                                            onClick={() =>
                                                reader.inspect(r.cardId)
                                            }
                                            className={cn(
                                                "flex cursor-pointer flex-col-reverse transition-opacity duration-(--motion-fast)",
                                                reader.hovered &&
                                                    reader.hovered !==
                                                        r.cardId &&
                                                    "opacity-35"
                                            )}
                                        >
                                            {Array.from(
                                                { length: r.count },
                                                (_, i) => (
                                                    <span
                                                        key={i}
                                                        className="pb-[2px]"
                                                    >
                                                        <span
                                                            className={cn(
                                                                "block",
                                                                TYPE_BG[t]
                                                            )}
                                                            style={{
                                                                height: block,
                                                            }}
                                                        />
                                                    </span>
                                                )
                                            )}
                                        </div>
                                    ))
                            )}
                        </div>
                    </div>
                ))}
            </div>
            <div className="grid grid-cols-8 gap-x-1.5 pt-1 text-center type-secondary text-text-muted sm:gap-x-2">
                {model.buckets.map((b) => (
                    <span key={b.index}>{b.label}</span>
                ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 type-secondary text-text-muted">
                {types.map((t) => (
                    <li key={t} className="flex items-center gap-1.5">
                        <span className={cn("size-2", TYPE_BG[t])} />
                        <span className="text-text">{TYPE_PLURAL[t]}</span>
                        {total(model.spells.filter((r) => r.type === t))}
                    </li>
                ))}
            </ul>
        </div>
    );
}

function Figure({ value, label }: { value: string | number; label: string }) {
    return (
        <div>
            <div className="type-page-title text-parchment">{value}</div>
            <div className="type-secondary text-text-muted">{label}</div>
        </div>
    );
}

function Stats({ model, reader }: { model: DeckModel; reader: CardReader }) {
    return (
        <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel density="comfortable" className="flex flex-col gap-3">
                <h2 className="type-panel-title text-parchment">Mana curve</h2>
                <BlockCurve model={model} reader={reader} />
            </Panel>
            <Panel
                density="comfortable"
                className="flex flex-col justify-between gap-5"
            >
                <div className="grid grid-cols-3 gap-2">
                    <Figure
                        value={model.average.toFixed(1)}
                        label="average mana value"
                    />
                    <Figure value={model.spellCount} label="spells" />
                    <Figure value={model.landCount} label="lands" />
                </div>
                <ManaBalance model={model} />
            </Panel>
        </div>
    );
}

function Gallery({ model, reader }: { model: DeckModel; reader: CardReader }) {
    const [by, setBy] = useState<GroupBy>("type");
    const groups: { title: string; rows: Row[] }[] = [
        ...groupRows(model, by),
        ...(model.side.length
            ? [{ title: "Sideboard", rows: model.side }]
            : []),
    ];
    return (
        <div className="flex flex-col gap-6">
            <div className="flex items-center gap-3">
                <span className="type-secondary text-text-muted max-sm:hidden">
                    Group by
                </span>
                <SegmentedControl
                    options={GROUPS}
                    value={by}
                    onChange={setBy}
                    ariaLabel="Group cards by"
                />
            </div>
            {groups.map((g) => (
                <section
                    key={g.title}
                    className={
                        g.title === "Sideboard"
                            ? "border-t border-border-subtle pt-5"
                            : undefined
                    }
                >
                    <h2 className="mb-2 flex items-baseline gap-2 type-panel-title text-parchment">
                        {g.title}
                        <span className="type-secondary text-text-muted">
                            {total(g.rows)}
                        </span>
                    </h2>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:gap-3 lg:grid-cols-7">
                        {g.rows.map((r) => (
                            <ProtoTile key={r.cardId} row={r} reader={reader} />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}

export default function VariantC({
    deck,
    model,
    onBack,
    actions,
}: VariantProps) {
    const reader = useCardReader({
        order: [...model.main, ...model.side],
        initialView: "printed",
    });
    return (
        <PageContainer
            title={deck.name}
            back={{ label: "Back", onBack }}
            subtitle={<DeckDetailMeta deck={deck} provenance="" />}
            actions={<div className="hidden gap-2 sm:flex">{actions}</div>}
        >
            <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 opacity-60 mask-x-from-80% mask-b-from-25% sm:h-96"
            >
                <FeaturedDeckArt
                    featuredCardId={deck.featuredCardId}
                    className="size-full"
                    objectPosition="object-[50%_25%]"
                />
                <div className="absolute inset-0 bg-linear-to-r from-surface-base via-surface-base/50 to-transparent" />
            </div>
            <Illegal deck={deck} />
            <div className="hidden flex-col gap-8 pt-6 sm:flex">
                <Stats model={model} reader={reader} />
                <Gallery model={model} reader={reader} />
            </div>
            <Tabs defaultValue="cards" className="sm:hidden">
                <TabsList className="mb-4">
                    <TabsTrigger value="cards">
                        Cards {deck.cards.length}
                    </TabsTrigger>
                    <TabsTrigger value="stats">Stats</TabsTrigger>
                </TabsList>
                <TabsContent value="cards">
                    <Gallery model={model} reader={reader} />
                </TabsContent>
                <TabsContent value="stats">
                    <Stats model={model} reader={reader} />
                </TabsContent>
            </Tabs>
            <div className="sticky bottom-0 z-20 -mx-4 mt-auto -mb-10 flex gap-2 border-t border-border-subtle bg-surface-base p-3 sm:hidden [&>*:last-child]:flex-1">
                {actions}
            </div>
            {reader.layer}
        </PageContainer>
    );
}
