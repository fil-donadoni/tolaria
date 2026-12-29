// PROTOTYPE — throwaway. Sideboarding's cascade heading: title, then count.
export default function ColumnHeader({
    title,
    count,
}: {
    title: string;
    count: number;
}) {
    return (
        <div className="mb-1.5 flex items-baseline justify-between text-xs">
            <span className="text-parchment">{title}</span>
            <span className="text-text-muted tabular-nums">{count}</span>
        </div>
    );
}
