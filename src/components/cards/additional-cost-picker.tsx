import type { AdditionalCostLeg } from "@convex/cards/types";
import CardChoiceMenu from "~/components/board/card-choice-menu";

type AdditionalCostPickerProps = {
    /** The PAYABLE legs of the card's caster-chosen additional cost
     *  (CR 601.2b) — already filtered by `payableAdditionalCostLegsForCard`,
     *  so every row here is one `announceCast` accepts. */
    legs: ReadonlyArray<AdditionalCostLeg>;
    cardName: string;
    /** The card being cast: the menu opens beside it. */
    anchor: Element | null;
    /** Called with the chosen `AdditionalCostLeg.id`. */
    onSelect: (legId: string) => void;
    /** Dismissed, or right after a pick. */
    onClose: () => void;
};

/** Cast-time picker for a CASTER-CHOSEN additional cost (CR 601.2b / 118.8 —
 *  Bitter Triumph's "As an additional cost to cast this spell, discard a card
 *  or pay 3 life"). The choice is made at ANNOUNCEMENT, before targets
 *  (CR 601.2c) and before any mana is paid (CR 601.2h), so it is collected here
 *  and dispatched as `announceCast`'s `additionalCostLegId` — the same
 *  plain-argument shape `ModePicker` (CR 700.2) and `AltCostPicker` (CR 118.9)
 *  use, never a server-raised pending choice.
 *
 *  Unlike `AltCostPicker` there is NO "pay the normal cost" row: an additional
 *  cost is paid ALONGSIDE the mana cost (CR 118.8), never instead of it, and a
 *  disjunction obliges exactly one leg. */
export default function AdditionalCostPicker({
    legs,
    cardName,
    anchor,
    onSelect,
    onClose,
}: AdditionalCostPickerProps) {
    return (
        <CardChoiceMenu
            items={legs.map((leg) => ({
                id: leg.id,
                oracleText: leg.label,
                hint: "Additional cost — paid as well as the mana cost",
            }))}
            anchor={anchor}
            title={cardName}
            onSelect={({ id }) => onSelect(id)}
            onClose={onClose}
        />
    );
}
