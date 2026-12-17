import type { AlternativeCost } from "@convex/cards/types";
import CardChoiceMenu from "~/components/board/card-choice-menu";
import type { LibraryTopCastChoice } from "~/lib/card-utils";
import type { MenuAbility } from "~/types/battlefield";

type AltCostPickerProps = {
    /** The card's alternative casting costs (CR 118.9). */
    altCosts: AlternativeCost[];
    /** CR 601.3c / 118.9b (issue #3280) — whether paying the PRINTED mana cost
     *  is a legal announcement right now. `false` when a board permission that
     *  waives the mana cost is the only thing licensing the cast (Aluren, off
     *  the caster's sorcery window): the permission's free cast is MANDATORY,
     *  so the "Pay mana cost" row would be a click the mutation is guaranteed
     *  to refuse and is not rendered. Server-projected
     *  (`printedCostCastUnavailable`), never re-derived here. */
    printedCostAvailable: boolean;
    /** CR 601.2b / 118.9 (issue #7525) — the printed cast off the top of the
     *  library may ride EITHER covering permission: the one that replaces the
     *  mana cost with life (Bolas's Citadel) or one that keeps it (Mystic
     *  Forge). The printed row then reads as the life payment and a second
     *  row pays the mana cost. Server-projected
     *  (`castManaCostReplacementDeclinable`), never re-derived here. */
    replacementDeclinable?: boolean;
    /** CR 119.4 (issue #7570) — the printed row pays life rather than mana
     *  (Bolas's Citadel), with or without a second row. */
    printedPaysLife?: boolean;
    /** CR 601.2b — what the printed row and the declining row say when the
     *  permission a cast from exile is made under decides the price: "Cast
     *  without paying its mana cost" beside "Pay mana cost". Absent = the
     *  library wording above. */
    printedRowLabel?: string;
    declineRowLabel?: string;
    /** CR 601.2b / 118.9 (issue #7570) — how each `altCosts` entry may be paid
     *  off the top of the library, one row per choice: Petty Theft for life,
     *  and for mana under a second grant keeping its cost. Absent = one plain
     *  row each. */
    altCostChoices?: Record<string, LibraryTopCastChoice[]>;
    cardName: string;
    /** The card being cast: the menu opens beside it. */
    anchor: Element | null;
    /** Called with the chosen alternative-cost id, or `undefined` to pay the
     *  normal mana cost; the second argument is `true` for the
     *  row that declines the replacement and pays the mana cost. */
    onSelect: (
        altCostId: string | undefined,
        declineManaCostReplacement?: true
    ) => void;
    /** Dismissed, or right after a pick. */
    onClose: () => void;
};

/** One way to pay, and what picking it reports. */
type PaymentRow = MenuAbility & { altCostId?: string; decline?: true };

/** CR 702.109a — Dash still pays MANA, just a DIFFERENT amount (`alt.mana`),
 *  unlike every other alternative cost here (Gush/evoke give up a
 *  permanent/life/hand card instead of mana). */
function altCostHint(
    alt: AlternativeCost,
    choice: LibraryTopCastChoice
): string {
    if (choice.decline) return "Pay its mana cost";
    if (choice.paysLife) return "Pay life equal to its mana value";
    return alt.mana
        ? "Alternative cost — a different mana cost"
        : "Alternative cost — instead of paying mana";
}

/** Cast-option picker for a spell with alternative casting costs (CR 118.9 —
 *  Gush / Thwart return Islands, Fireblast sacrifices Mountains). Offers the
 *  normal mana cost plus each declared alternative; selecting one dispatches
 *  `announceCast` with the matching `alternativeCostId`. */
export default function AltCostPicker({
    altCosts,
    printedCostAvailable,
    replacementDeclinable = false,
    printedPaysLife = false,
    printedRowLabel,
    declineRowLabel = "Pay mana cost",
    altCostChoices,
    cardName,
    anchor,
    onSelect,
    onClose,
}: AltCostPickerProps) {
    const rows: PaymentRow[] = [];
    if (printedCostAvailable)
        rows.push({
            id: "printed",
            oracleText:
                printedRowLabel ??
                (replacementDeclinable || printedPaysLife
                    ? "Pay life equal to its mana value"
                    : "Pay mana cost"),
        });
    if (replacementDeclinable)
        rows.push({
            id: "printed:mana",
            oracleText: declineRowLabel,
            decline: true,
        });
    for (const alt of altCosts)
        for (const choice of altCostChoices?.[alt.id] ?? [{ paysLife: false }])
            rows.push({
                id: `alt:${alt.id}:${choice.decline ? "mana" : "default"}`,
                oracleText: alt.description,
                hint: altCostHint(alt, choice),
                altCostId: alt.id,
                decline: choice.decline,
            });
    return (
        <CardChoiceMenu
            items={rows}
            anchor={anchor}
            title={cardName}
            onSelect={({ altCostId, decline }) => onSelect(altCostId, decline)}
            onClose={onClose}
        />
    );
}
