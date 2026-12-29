// PROTOTYPE — throwaway (branch prototype/deck-page).
import { useMemo } from "react";
import type { CardReader } from "./use-card-reader";
import { MANA_COLORS } from "@convex/gre/manaColors";
import type { Color } from "@convex/cards/types";
import type { LobbyDeck } from "~/lib/deckTypes";
import {
    definitionOfDeckEntry,
    useDeckCardShapeResolver,
    type DeckCardShapeResolver,
} from "~/lib/deckCardShape";
import { manaCostToString } from "~/lib/card-utils";
import { computeDeckStats, CURVE_LABELS } from "~/lib/deckStats";

export type ProtoType =
    | "Creature"
    | "Planeswalker"
    | "Instant"
    | "Sorcery"
    | "Artifact"
    | "Enchantment"
    | "Battle"
    | "Land"
    | "Other";

export const TYPE_ORDER: readonly ProtoType[] = [
    "Creature",
    "Planeswalker",
    "Instant",
    "Sorcery",
    "Artifact",
    "Enchantment",
    "Battle",
    "Land",
    "Other",
];

/** Same fixed slots as the Stats dialog's type band. */
export const TYPE_BG: Record<ProtoType, string> = {
    Artifact: "bg-chart-cat-1",
    Battle: "bg-chart-cat-2",
    Creature: "bg-chart-cat-3",
    Enchantment: "bg-chart-cat-4",
    Instant: "bg-chart-cat-5",
    Land: "bg-chart-cat-6",
    Planeswalker: "bg-chart-cat-7",
    Sorcery: "bg-chart-cat-8",
    Other: "bg-border-strong",
};

export const TYPE_PLURAL: Record<ProtoType, string> = {
    Creature: "Creatures",
    Planeswalker: "Planeswalkers",
    Instant: "Instants",
    Sorcery: "Sorceries",
    Artifact: "Artifacts",
    Enchantment: "Enchantments",
    Battle: "Battles",
    Land: "Lands",
    Other: "Other",
};

/** W U B R G, then M (two or more colours) and C (none). */
export type ColorKey = "W" | "U" | "B" | "R" | "G" | "M" | "C";
export const COLOR_ORDER: readonly ColorKey[] = [
    "W",
    "U",
    "B",
    "R",
    "G",
    "M",
    "C",
];
export const COLOR_BG: Record<ColorKey, string> = {
    W: "bg-mana-white",
    U: "bg-mana-blue",
    B: "bg-mana-black",
    R: "bg-mana-red",
    G: "bg-mana-green",
    M: "bg-chart-cat-4",
    C: "bg-border-strong",
};
export const COLOR_NAME: Record<ColorKey, string> = {
    W: "White",
    U: "Blue",
    B: "Black",
    R: "Red",
    G: "Green",
    M: "Multicolour",
    C: "Colourless",
};

/** One distinct card with its copies. */
export interface Row {
    cardId: string;
    name: string;
    count: number;
    isLand: boolean;
    mv: number;
    /** Curve bucket 0..7 (7 = 7+). */
    bucket: number;
    color: ColorKey;
    type: ProtoType;
    cost: string;
    /** Per ONE copy. */
    pips: Partial<Record<Color, number>>;
    /** Colours this card can produce. */
    makes: readonly Color[];
}

/** The cards a chart, a row or a colour put in the spotlight. */
export interface Focus {
    /** Picked on the page's own curve: the cards light up where they are, so
     *  no list of them is needed. */
    inPlace?: boolean;
    title: string;
    ids: ReadonlySet<string>;
}
export type SetFocus = (focus: Focus | null) => void;

export const focusOf = (title: string, rows: readonly Row[]): Focus => ({
    title,
    ids: new Set(rows.map((r) => r.cardId)),
});

function toRows(
    cards: LobbyDeck["cards"],
    resolve: DeckCardShapeResolver
): Row[] {
    const byId = new Map<string, Row>();
    for (const c of cards) {
        const seen = byId.get(c.cardId);
        if (seen) {
            seen.count += 1;
            continue;
        }
        const def = definitionOfDeckEntry(c.cardId, c);
        const shape = resolve(c.cardId, c);
        const isLand = shape?.isLand ?? false;
        const mv = shape?.manaValue ?? 0;
        const colors = shape?.colors ?? [];
        const types = (def?.types ?? []) as string[];
        const type = isLand
            ? "Land"
            : (TYPE_ORDER.find((t) => types.includes(t)) ?? "Other");
        const own = computeDeckStats([c]);
        byId.set(c.cardId, {
            pips: own.pips,
            makes: MANA_COLORS.filter(
                (m) => own.sources.lands[m] || own.sources.nonlands[m]
            ),
            cardId: c.cardId,
            name: c.cardName ?? def?.name ?? c.cardId,
            count: 1,
            isLand,
            mv,
            bucket: Math.min(mv, CURVE_LABELS.length - 1),
            color:
                colors.length > 1
                    ? "M"
                    : ((colors[0] as ColorKey | undefined) ?? "C"),
            type,
            cost: manaCostToString(def?.manaCost),
        });
    }
    return [...byId.values()].sort(
        (a, b) => a.mv - b.mv || a.name.localeCompare(b.name)
    );
}

export const total = (rows: readonly Row[]) =>
    rows.reduce((n, r) => n + r.count, 0);

export function useDeckModel(deck: LobbyDeck) {
    const resolve = useDeckCardShapeResolver(deck.format === "manual");
    return useMemo(() => {
        const main = toRows(deck.cards, resolve);
        const side = toRows(deck.sideboard ?? [], resolve);
        const spells = main.filter((r) => !r.isLand);
        const lands = main.filter((r) => r.isLand);
        const buckets = CURVE_LABELS.map((label, i) => {
            const rows = spells.filter((r) => r.bucket === i);
            return { label, index: i, rows, count: total(rows) };
        });
        const spellCount = total(spells);
        const mana = MANA_COLORS.map((color) => {
            const asking = main.filter((r) => r.pips[color]);
            const making = main.filter((r) => r.makes.includes(color));
            return {
                color,
                asking,
                making,
                pips: asking.reduce(
                    (n, r) => n + (r.pips[color] ?? 0) * r.count,
                    0
                ),
                sources: total(making),
            };
        }).filter((m) => m.pips > 0);
        const colors = COLOR_ORDER.map((key) => {
            const rows = spells.filter((r) => r.color === key);
            const m = mana.find((x) => x.color === key);
            return {
                key,
                rows,
                perBucket: buckets.map((b) =>
                    total(b.rows.filter((r) => r.color === key))
                ),
                /** null: not a colour of mana the deck asks for. */
                pips: m ? m.pips : null,
                sources: m ? m.sources : null,
            };
        }).filter((c) => c.rows.length > 0 || c.sources !== null);
        const byType = TYPE_ORDER.map((type) => ({
            type,
            rows: main.filter((r) => r.type === type),
        })).filter((g) => g.rows.length > 0);
        return {
            main,
            side,
            spells,
            lands,
            buckets,
            max: Math.max(1, ...buckets.map((b) => b.count)),
            spellCount,
            totalValue: spells.reduce((n, r) => n + r.mv * r.count, 0),
            size: total(main),
            landCount: total(lands),
            average:
                spellCount === 0
                    ? 0
                    : spells.reduce((n, r) => n + r.mv * r.count, 0) /
                      spellCount,
            mana,
            colors,
            byType,
        };
    }, [deck.cards, deck.sideboard, resolve]);
}
export type DeckModel = ReturnType<typeof useDeckModel>;

export interface ViewProps {
    reader: CardReader;
    model: DeckModel;
    focus: Focus | null;
    setFocus: SetFocus;
}
