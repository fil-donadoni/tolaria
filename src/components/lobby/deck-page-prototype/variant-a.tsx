// PROTOTYPE A — "The curve is the deck": each bar stands on the pile of cards
// it counts, one shared axis. Phone: the chart sticks and jumps to a section.
import { useState } from "react";
import DeckDetailMeta from "~/components/lobby/deck-detail-meta";
import ManaSymbol from "~/components/cards/mana-symbol";
import PageContainer from "~/components/ui/page-container";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { cn } from "~/lib/utils";
import {
    COLOR_BG,
    COLOR_NAME,
    COLOR_ORDER,
    total,
    type DeckModel,
    type Row,
    type VariantProps,
} from "./deck-model";
import { Illegal } from "./proto-bits";
import ProtoTile from "./proto-tile";
import { useCardReader, type CardReader } from "./use-card-reader";

function ColorBar({
    rows,
    count,
    max,
    height,
}: {
    rows: Row[];
    count: number;
    max: number;
    height: number;
}) {
    const segments = COLOR_ORDER.map((c) => ({
        c,
        n: total(rows.filter((r) => r.color === c)),
    })).filter((s) => s.n > 0);
    return (
        <div className="flex w-full flex-col items-center justify-end gap-1">
            {count > 0 && (
                <span className="type-body font-semibold text-parchment tabular-nums">
                    {count}
                </span>
            )}
            <div
                className="flex w-full flex-col-reverse gap-[2px] overflow-hidden rounded-t-sm"
                style={{ height: (count / max) * height }}
            >
                {segments.map((s) => {
                    const px = (s.n / max) * height;
                    return (
                        <ControlTooltip
                            key={s.c}
                            side="right"
                            label={`${COLOR_NAME[s.c]}: ${s.n}`}
                            trigger={
                                <div
                                    className={cn(
                                        "flex min-h-[3px] w-full items-center justify-center",
                                        COLOR_BG[s.c]
                                    )}
                                    style={{ flexGrow: s.n, flexBasis: 0 }}
                                >
                                    {px >= 20 && s.c !== "M" && (
                                        <ManaSymbol
                                            symbol={s.c}
                                            className="size-4"
                                        />
                                    )}
                                </div>
                            }
                        />
                    );
                })}
            </div>
        </div>
    );
}

function ColorLegend({ model }: { model: DeckModel }) {
    const present = COLOR_ORDER.filter((c) =>
        model.spells.some((r) => r.color === c)
    );
    return (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 type-secondary text-text-muted">
            {present.map((c) => (
                <li key={c} className="flex items-center gap-1.5">
                    <span className={cn("size-2", COLOR_BG[c])} />
                    {COLOR_NAME[c]}
                </li>
            ))}
        </ul>
    );
}

function Pile({ rows, reader }: { rows: Row[]; reader: CardReader }) {
    return (
        <div className="flex flex-col">
            {rows.map((r, i) => (
                <div
                    key={r.cardId}
                    className={i < rows.length - 1 ? "h-12" : undefined}
                >
                    <ProtoTile row={r} reader={reader} badgeAt="strip" />
                </div>
            ))}
        </div>
    );
}

function LandSummary({ model }: { model: DeckModel }) {
    return (
        <div className="flex flex-col justify-end gap-1">
            {model.mana
                .filter((m) => m.sources > 0)
                .map((m) => (
                    <span
                        key={m.color}
                        className="flex items-center gap-1.5 type-secondary text-text-muted"
                    >
                        <ManaSymbol symbol={m.color} className="size-4" />
                        {m.sources} sources
                    </span>
                ))}
        </div>
    );
}

export default function VariantA({
    deck,
    model,
    onBack,
    actions,
}: VariantProps) {
    const reader = useCardReader({
        order: [...model.lands, ...model.spells, ...model.side],
    });
    const [active, setActive] = useState<number | null>(null);
    const jump = (id: string, i: number) => {
        setActive(i);
        document
            .getElementById(id)
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const filled = model.buckets.filter((b) => b.count > 0);

    return (
        <PageContainer
            title={deck.name}
            back={{ label: "Back", onBack }}
            subtitle={<DeckDetailMeta deck={deck} provenance="" />}
            actions={actions}
        >
            <Illegal deck={deck} />

            {/* ── Desktop, tablet, landscape phone ── */}
            <div className="hidden md:block">
                <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
                    <h2 className="type-section-title text-parchment">
                        Mana curve
                    </h2>
                    <ColorLegend model={model} />
                    <span className="ml-auto type-secondary text-text-muted">
                        Average mana value{" "}
                        <strong className="text-parchment">
                            {model.average.toFixed(2)}
                        </strong>{" "}
                        · {model.spellCount} spells · {model.landCount} lands
                    </span>
                </div>
                <div className="grid grid-cols-[repeat(9,minmax(0,1fr))] gap-x-2">
                    <div className="flex h-44 flex-col justify-end pr-2 pb-2">
                        <LandSummary model={model} />
                    </div>
                    {model.buckets.map((b) => (
                        <div
                            key={b.index}
                            className="flex h-44 items-end border-b border-border-strong px-[18%]"
                        >
                            <ColorBar
                                rows={b.rows}
                                count={b.count}
                                max={model.max}
                                height={140}
                            />
                        </div>
                    ))}
                    <div className="flex items-baseline justify-between py-2 pr-2 type-secondary">
                        <span className="font-semibold text-parchment">
                            Lands
                        </span>
                        <span className="text-text-muted">
                            {model.landCount}
                        </span>
                    </div>
                    {model.buckets.map((b) => (
                        <div
                            key={b.index}
                            className={cn(
                                "py-2 text-center type-secondary font-semibold",
                                b.count
                                    ? "text-parchment"
                                    : "text-text-disabled"
                            )}
                        >
                            {b.label}
                        </div>
                    ))}
                    <Pile rows={model.lands} reader={reader} />
                    {model.buckets.map((b) => (
                        <Pile key={b.index} rows={b.rows} reader={reader} />
                    ))}
                </div>
            </div>

            {/* ── Portrait phone ── */}
            <div className="md:hidden">
                <div className="sticky top-0 z-20 -mx-4 border-b border-border-subtle bg-surface-base px-4 pt-2">
                    <div className="grid grid-cols-9 gap-1">
                        {model.buckets.map((b) =>
                            b.count === 0 ? (
                                <span
                                    key={b.index}
                                    className="flex h-28 flex-col justify-end pb-1 text-center text-xs font-semibold text-text-disabled"
                                >
                                    <span className="border-t border-border-strong pt-1">
                                        {b.label}
                                    </span>
                                </span>
                            ) : (
                                <Button
                                    key={b.index}
                                    variant="ghost"
                                    size="regular"
                                    aria-label={`Mana value ${b.label}: ${b.count} cards`}
                                    onClick={() =>
                                        jump(`mv-${b.index}`, b.index)
                                    }
                                    className="h-28 flex-col justify-end gap-1 px-0 pb-1"
                                >
                                    <ColorBar
                                        rows={b.rows}
                                        count={b.count}
                                        max={model.max}
                                        height={58}
                                    />
                                    <span
                                        className={cn(
                                            "w-full border-t border-border-strong pt-1",
                                            active === b.index &&
                                                "border-accent text-parchment"
                                        )}
                                    >
                                        {b.label}
                                    </span>
                                </Button>
                            )
                        )}
                        <Button
                            variant="ghost"
                            size="regular"
                            aria-label={`Lands: ${model.landCount}`}
                            onClick={() => jump("mv-lands", 99)}
                            className="h-28 flex-col justify-end gap-1 px-0 pb-1"
                        >
                            <span className="type-body font-semibold">
                                {model.landCount}
                            </span>
                            <span
                                className={cn(
                                    "w-full border-t border-border-strong pt-1",
                                    active === 99 &&
                                        "border-accent text-parchment"
                                )}
                            >
                                Land
                            </span>
                        </Button>
                    </div>
                </div>
                {filled.map((b) => (
                    <PhoneSection
                        key={b.index}
                        id={`mv-${b.index}`}
                        title={`Mana value ${b.label}`}
                        rows={b.rows}
                        reader={reader}
                    />
                ))}
                <PhoneSection
                    id="mv-lands"
                    title="Lands"
                    rows={model.lands}
                    reader={reader}
                />
            </div>

            {model.side.length > 0 && (
                <section className="border-t border-border-subtle pt-4">
                    <h2 className="mb-3 flex items-baseline gap-2 type-section-title text-parchment">
                        Sideboard
                        <span className="type-body text-text-muted">
                            {total(model.side)}
                        </span>
                    </h2>
                    <div className="grid grid-cols-4 gap-2 md:grid-cols-9">
                        {model.side.map((r) => (
                            <ProtoTile key={r.cardId} row={r} reader={reader} />
                        ))}
                    </div>
                </section>
            )}
            {reader.layer}
        </PageContainer>
    );
}

function PhoneSection({
    id,
    title,
    rows,
    reader,
}: {
    id: string;
    title: string;
    rows: Row[];
    reader: CardReader;
}) {
    return (
        <section id={id} className="scroll-mt-36 pt-4">
            <h2 className="mb-2 flex items-baseline justify-between type-panel-title text-parchment">
                {title}
                <span className="type-secondary text-text-muted">
                    {total(rows)}
                </span>
            </h2>
            <div className="grid grid-cols-4 gap-2">
                {rows.map((r) => (
                    <ProtoTile key={r.cardId} row={r} reader={reader} />
                ))}
            </div>
        </section>
    );
}
