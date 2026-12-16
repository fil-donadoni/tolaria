import type { AnnouncedTargetRoleRow } from "~/lib/announced-target-roles";

/** The per-target roster of a group whose slots receive different halves of
 *  the effect (CR 601.2c, issue #4193): which click buys which. `aria-live`
 *  so the marker moving between picks is announced. Empty rows render
 *  nothing. */
export default function TargetRoleRows({
    rows,
}: {
    rows: AnnouncedTargetRoleRow[];
}) {
    if (rows.length === 0) return null;
    return (
        <ol
            data-announced-target-roles
            aria-live="polite"
            className="flex flex-col gap-0.5 text-xs"
        >
            {rows.map((row) => (
                <li
                    key={row.slot}
                    data-target-role-slot={row.slot}
                    data-target-role-status={row.status}
                    className={
                        row.status === "current"
                            ? "text-signal-target-strong"
                            : row.status === "picked"
                              ? "text-text-muted line-through"
                              : "text-text-muted"
                    }
                >
                    <span className="tabular-nums">{row.slot}.</span> {row.role}
                    {row.status === "current" && " — pick now"}
                </li>
            ))}
        </ol>
    );
}
