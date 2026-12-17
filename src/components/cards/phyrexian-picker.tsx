import type { PhyrexianSplitChoice } from "~/lib/card-utils";
import CardChoiceMenu from "~/components/board/card-choice-menu";

type PhyrexianPickerProps = {
    /** The affordable mana-vs-life split options (CR 107.4f). */
    choices: PhyrexianSplitChoice[];
    cardName: string;
    /** The card being cast, or whose ability is activated: the menu opens
     *  beside it. */
    anchor: Element | null;
    /** Called with the chosen number of `{C/P}` pips to pay with life. */
    onSelect: (lifePips: number) => void;
    /** Dismissed, or right after a pick. */
    onClose: () => void;
};

/** Cast-time split picker for a Phyrexian-mana spell (CR 107.4f — each `{C/P}`
 *  pip is paid with the colour of mana OR 2 life, the caster's choice). Shown
 *  only when BOTH legs are affordable for at least one pip (the projection gates
 *  this via `phyrexianOptions`); each row pays a distinct number of pips with
 *  life, and selecting one dispatches `announceCast` with the matching
 *  `phyrexianLifePips`. */
export default function PhyrexianPicker({
    choices,
    cardName,
    anchor,
    onSelect,
    onClose,
}: PhyrexianPickerProps) {
    return (
        <CardChoiceMenu
            items={choices.map(({ lifePips, label }) => ({
                id: String(lifePips),
                oracleText: `Pay ${label}`,
                lifePips,
            }))}
            anchor={anchor}
            title={cardName}
            subtitle="Pay each Phyrexian symbol with mana or 2 life"
            onSelect={({ lifePips }) => onSelect(lifePips)}
            onClose={onClose}
        />
    );
}
