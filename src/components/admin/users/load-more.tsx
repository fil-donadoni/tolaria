import type { PaginationStatus } from "convex/react";
import { Button } from "@/components/ui/button";

/** The foot of a paginated table: loading, more to load, or nothing. */
export default function LoadMore({
    status,
    onMore,
}: {
    status: PaginationStatus;
    onMore: () => void;
}) {
    if (status === "Exhausted") return null;
    if (status === "LoadingFirstPage")
        return <p className="type-body text-text-muted">Loading…</p>;
    return (
        <Button
            variant="secondary"
            className="self-center"
            disabled={status === "LoadingMore"}
            onClick={onMore}
        >
            Load more
        </Button>
    );
}
