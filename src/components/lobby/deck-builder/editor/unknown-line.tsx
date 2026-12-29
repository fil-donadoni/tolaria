import { Button } from "~/components/ui/button";

/** A line of the pasted list no card answers to, with the names nearest to
 *  it. */
export default function UnknownLine({
    line,
    near,
    onPick,
}: {
    line: string;
    near: readonly string[];
    onPick: (name: string) => void;
}) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <span className="type-body text-danger-strong">{line}</span>
            {near.length === 0 && (
                <span className="type-secondary text-text-muted">
                    No card is close to this name.
                </span>
            )}
            {near.map((name) => (
                <Button
                    key={name}
                    variant="secondary"
                    onClick={() => onPick(name)}
                >
                    {name}
                </Button>
            ))}
        </div>
    );
}
