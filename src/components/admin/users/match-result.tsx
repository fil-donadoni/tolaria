import type { AdminUserMatch } from "@/lib/adminUsers";

const RESULT: Record<
    AdminUserMatch["result"],
    { label: string; className: string }
> = {
    win: { label: "Win", className: "text-success-strong" },
    loss: { label: "Loss", className: "text-danger-strong" },
    draw: { label: "Draw", className: "text-text-muted" },
    none: { label: "—", className: "text-text-disabled" },
};

/** The result from this User's side, with the Match's score. */
export default function MatchResult({
    match,
}: {
    match: Pick<AdminUserMatch, "result" | "gamesWon" | "gamesLost">;
}) {
    const r = RESULT[match.result];
    return (
        <span className={`font-medium ${r.className}`}>
            {r.label}
            {match.result !== "none" && (
                <span className="tabular-nums">
                    {" "}
                    {match.gamesWon}–{match.gamesLost}
                </span>
            )}
        </span>
    );
}
