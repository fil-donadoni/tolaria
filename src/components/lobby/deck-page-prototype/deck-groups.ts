// PROTOTYPE — throwaway. How both views lay the deck out: the deckbuilder's
// Groupings, and its "Split creatures" cut into two bands.
import type { GroupingKind } from "@convex/deckLayout";
import {
    COLOR_NAME,
    COLOR_ORDER,
    total,
    TYPE_PLURAL,
    type ColorKey,
    type DeckModel,
    type Row,
} from "./deck-model";

export interface DeckGroup {
    key: string;
    title: string;
    rows: Row[];
    /** Heads a colour's column with its symbol. */
    color?: ColorKey;
}
export interface DeckBand {
    key: "all" | "creatures" | "others";
    /** Maindeck copies in the band. */
    count: number;
    /** An empty group keeps its column, so the two bands line up. */
    groups: DeckGroup[];
}

function mainGroups(model: DeckModel, grouping: GroupingKind): DeckGroup[] {
    if (grouping === "none")
        return [
            {
                key: "all",
                title: "All",
                rows: [...model.spells, ...model.lands],
            },
        ];
    const groups: DeckGroup[] =
        grouping === "mv"
            ? model.buckets.map((b) => ({
                  key: `mv-${b.index}`,
                  title: `MV ${b.label}`,
                  rows: b.rows,
              }))
            : grouping === "color"
              ? COLOR_ORDER.map((c) => ({
                    key: c,
                    title: COLOR_NAME[c],
                    color: c,
                    rows: model.spells.filter((r) => r.color === c),
                }))
              : model.byType
                    .filter((g) => g.type !== "Land")
                    .map((g) => ({
                        key: g.type,
                        title: TYPE_PLURAL[g.type],
                        rows: g.rows,
                    }));
    return [
        ...groups,
        { key: "lands", title: "Lands", rows: model.lands },
    ].filter((g) => g.rows.length > 0);
}

export function deckBands(
    model: DeckModel,
    grouping: GroupingKind,
    split: boolean
): DeckBand[] {
    const all = mainGroups(model, grouping);
    const side: DeckGroup[] =
        model.side.length > 0
            ? [{ key: "side", title: "Sideboard", rows: model.side }]
            : [];
    if (!split)
        return [{ key: "all", count: model.size, groups: [...all, ...side] }];
    const cut = (creatures: boolean) => {
        const groups = all.map((g) => ({
            ...g,
            rows: g.rows.filter((r) => r.isCreature === creatures),
        }));
        // Types never share a column across the bands: nothing to line up.
        return grouping === "type"
            ? groups.filter((g) => g.rows.length > 0)
            : groups;
    };
    const count = (groups: DeckGroup[]) =>
        groups.reduce((n, g) => n + total(g.rows), 0);
    const creatures = cut(true);
    const others = cut(false);
    return [
        { key: "creatures", count: count(creatures), groups: creatures },
        {
            key: "others",
            count: count(others),
            groups: [...others, ...side],
        },
    ];
}
