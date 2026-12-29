/** One headline number of the deck, with what it counts. */
export default function DeckStatFigure({
    value,
    label,
}: {
    value: string | number;
    label: string;
}) {
    return (
        <div>
            <div className="type-section-title text-parchment">{value}</div>
            <div className="type-secondary text-text-muted">{label}</div>
        </div>
    );
}
