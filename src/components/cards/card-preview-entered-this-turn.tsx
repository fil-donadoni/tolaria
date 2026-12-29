/** "Entered this turn" line of the card preview (CR 302.6): a permanent that
 *  entered the battlefield this turn cannot attack or use a {T} ability once it
 *  is a creature. A control change does not count. Text only; renders nothing
 *  otherwise. */
export default function CardPreviewEnteredThisTurn({
    entered,
    className = "text-sm",
}: {
    entered: boolean;
    className?: string;
}) {
    if (!entered) return null;
    return (
        <div
            data-entered-this-turn
            className={`border-t border-border-subtle pt-2 ${className} font-semibold text-accent-strong`}
        >
            Entered this turn
        </div>
    );
}
