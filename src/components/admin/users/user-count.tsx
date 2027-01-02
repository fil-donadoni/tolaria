/** One number of a grouped row, over its label. */
export default function UserCount({
    label,
    value,
}: {
    label: string;
    value: number;
}) {
    return (
        <span className="flex flex-col lg:w-20 lg:items-end">
            <span className="type-panel-title text-text">{value}</span>
            <span className="type-secondary text-text-muted">{label}</span>
        </span>
    );
}
