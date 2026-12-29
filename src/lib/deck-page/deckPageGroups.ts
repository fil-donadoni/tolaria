import {
    CATCH_ALL_COLUMN_ID,
    createColumnLayout,
    parseColumnId,
    resolveColumnLayout,
    type CardLookup,
    type ColumnLayout,
    type GroupingKind,
} from "@convex/deckLayout";
import type { CardType } from "@convex/cards/types";
import { CARD_TYPE_PLURAL } from "./deckPageLabels";
import type { DeckPageModel } from "./deckPageModel";
import type {
    DeckBand,
    DeckColorKey,
    DeckGroup,
    DeckRow,
} from "./deckPageTypes";
import { totalCopies } from "./deckRows";

/** The key of the group that holds the whole Sideboard. */
export const SIDEBOARD_GROUP = "side";

/** The heading for the cards nothing on the client can describe. */
const UNKNOWN_TITLE = "Other";

function colorOf(columnKey: string): DeckColorKey | undefined {
    if (columnKey === "lands") return undefined;
    if (columnKey === "multicolor") return "M";
    if (columnKey === "colorless") return "C";
    return columnKey as DeckColorKey;
}

function typeOf(columnKey: string): CardType | undefined {
    return (Object.keys(CARD_TYPE_PLURAL) as CardType[]).find(
        (t) => t.toLowerCase() === columnKey
    );
}

/** The player's own arrangement of the Maindeck: their Columns, and where they
 *  pinned a card. */
export type OwnColumns = Pick<ColumnLayout, "manualColumns" | "pins">;

/**
 * `rows` under a Grouping, empty groups dropped, Lands last (issue #15161).
 *
 * The Column Layout engine decides where a card lands, as it does in the
 * deckbuilder, so one card cannot sit in different columns on the two screens.
 * The deck page always passes a fresh layout. The editor's Piles pass the
 * deck's `own` Columns and Card Pins (issue #15196): the player's Columns come
 * after every generated group and stay while empty.
 */
export function groupDeckRows(
    rows: readonly DeckRow[],
    grouping: GroupingKind,
    lookup: CardLookup,
    own?: OwnColumns
): DeckGroup[] {
    const groups = resolveColumnLayout<DeckRow>({
        layout: createColumnLayout({ ...own, grouping, ordering: "mv" }),
        items: rows,
        adapter: { cardId: (r) => r.cardId, pinKey: (r) => r.cardId },
        lookup,
    })
        .filter((column) => column.items.length > 0 || column.kind === "manual")
        .map((column): DeckGroup => {
            const parsed = parseColumnId(column.id);
            const type =
                parsed?.namespace === "type" ? typeOf(parsed.key) : undefined;
            const color =
                parsed?.namespace === "color" ? colorOf(parsed.key) : undefined;
            return {
                key: column.id,
                title:
                    column.id === CATCH_ALL_COLUMN_ID
                        ? UNKNOWN_TITLE
                        : type
                          ? CARD_TYPE_PLURAL[type]
                          : column.label,
                rows:
                    grouping === "none"
                        ? [
                              ...column.items.filter((r) => !r.isLand),
                              ...column.items.filter((r) => r.isLand),
                          ]
                        : column.items,
                ...(color && { color }),
                ...(type && { type }),
                ...(column.kind === "manual" && { manual: true as const }),
            };
        });
    const isLands = (g: DeckGroup) => parseColumnId(g.key)?.key === "lands";
    return [
        ...groups.filter((g) => !g.manual && !isLands(g)),
        ...groups.filter((g) => !g.manual && isLands(g)),
        ...groups.filter((g) => g.manual),
    ];
}

/** What both views draw: the Maindeck's groups, cut in creatures and
 *  non-creatures when `split`, then the player's own Columns and the
 *  Sideboard, both whole and last. */
export function deckBands(
    model: DeckPageModel,
    grouping: GroupingKind,
    split: boolean,
    own?: OwnColumns
): DeckBand[] {
    const all = groupDeckRows(model.main, grouping, model.lookup, own);
    const side: DeckGroup[] =
        model.side.length > 0
            ? [{ key: SIDEBOARD_GROUP, title: "Sideboard", rows: model.side }]
            : [];
    if (!split)
        return [{ key: "all", count: model.size, groups: [...all, ...side] }];

    const cut = (creatures: boolean) => {
        const groups = all
            .filter((g) => !g.manual)
            .map((g) => ({
                ...g,
                rows: g.rows.filter((r) => r.isCreature === creatures),
            }));
        // An empty group keeps its place so the columns line up across the
        // divider. A type sits on one side only: nothing to line up.
        return grouping === "type" || grouping === "none"
            ? groups.filter((g) => g.rows.length > 0)
            : groups;
    };
    const count = (creatures: boolean) =>
        totalCopies(model.main.filter((r) => r.isCreature === creatures));
    const manual = all.filter((g) => g.manual);
    return [
        { key: "creatures", count: count(true), groups: cut(true) },
        {
            key: "others",
            count: count(false),
            groups: [...cut(false), ...manual, ...side],
        },
    ];
}
