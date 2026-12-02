// PROTOTYPE (throwaway) — the cards of the gallery, in one or two lanes.
import CardImage from "../../cards/card-image";
import type { GalleryItem } from "./gallery-model";

type GalleryCardsProps = {
    groups: { label?: string; items: GalleryItem[] }[];
    selected: ReadonlySet<string>;
    onToggle: (key: string) => void;
    /** card width in px */
    width: number;
    /** row = one scrolling line; grid = wraps */
    flow: "row" | "grid";
};

export default function GalleryCards({
    groups,
    selected,
    onToggle,
    width,
    flow,
}: GalleryCardsProps) {
    const height = Math.round(width * 1.4);
    return (
        <div
            className={
                flow === "row"
                    ? "flex items-start gap-6"
                    : "flex flex-col gap-3"
            }
        >
            {groups.map((g, gi) => (
                <div key={g.label ?? gi} className="min-w-0">
                    {g.label && (
                        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
                            {g.label} · {g.items.length}
                        </div>
                    )}
                    <div
                        className={
                            flow === "row"
                                ? "flex gap-2"
                                : "flex flex-wrap gap-2"
                        }
                        style={{ minHeight: height, minWidth: width }}
                    >
                        {g.items.map((it, i) => {
                            const on = selected.has(it.key);
                            return (
                                <button
                                    key={it.key}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => onToggle(it.key)}
                                    className="relative shrink-0 rounded-[6px] transition-transform duration-150"
                                    style={{
                                        width,
                                        height,
                                        transform: on
                                            ? "translateY(-6px)"
                                            : undefined,
                                        outline: on
                                            ? "2px solid var(--color-accent-strong)"
                                            : undefined,
                                        outlineOffset: 2,
                                    }}
                                >
                                    <CardImage
                                        card={it.card}
                                        sizes={`${width}px`}
                                    />
                                    {g.label && (
                                        <span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 text-xs font-bold text-text-primary">
                                            {i + 1}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
}
