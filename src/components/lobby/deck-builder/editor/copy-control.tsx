import { Minus, Plus } from "lucide-react";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

/** "− n +" for the copies of a card in one zone, finger-sized on touch. */
export default function CopyControl({
    name,
    count,
    label,
    onAdd,
    onRemove,
}: {
    name: string;
    count: number;
    /** The zone, where both have their counter. */
    label?: string;
    onAdd: () => void;
    onRemove: () => void;
}) {
    const where = label ? `, ${label}` : "";
    return (
        <div
            className={cn(
                "flex items-center",
                label ? "gap-1" : "justify-between"
            )}
        >
            {label && (
                <span className="mr-auto type-body text-text">{label}</span>
            )}
            <Button
                variant="secondary"
                size="icon-large"
                disabled={count === 0}
                aria-label={`Remove one ${name}${where}`}
                onClick={onRemove}
            >
                <Minus />
            </Button>
            <span className="min-w-5 text-center type-body font-bold text-parchment tabular-nums">
                {count}
            </span>
            <Button
                variant="secondary"
                size="icon-large"
                aria-label={`Add one ${name}${where}`}
                onClick={onAdd}
            >
                <Plus />
            </Button>
        </div>
    );
}
