// When the User is here: weekday by hour, the darker the more often.
import { WEEKDAYS, type Presence } from "@/lib/adminUsers";

const LEVELS = [
    "bg-surface-elevated",
    "bg-accent-strong/25",
    "bg-accent-strong/50",
    "bg-accent-strong/75",
    "bg-accent-strong",
];

function level(count: number, peak: number): string {
    return LEVELS[count === 0 ? 0 : Math.ceil((count / peak) * 4)]!;
}

const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;

export default function PresenceGrid({ presence }: { presence: Presence }) {
    const { grid, peak, busiest } = presence;
    if (!busiest)
        return (
            <p className="type-body text-text-muted">
                No visit recorded in the last 90 days.
            </p>
        );
    const summary = `Most often on ${WEEKDAYS[busiest.weekday]} at ${hour(busiest.hour)}`;
    return (
        <div className="flex flex-col gap-3">
            <div
                role="img"
                aria-label={summary}
                className="grid grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] items-center gap-0.5"
            >
                {grid.map((row, weekday) => (
                    <div key={weekday} className="contents">
                        <span className="type-secondary text-text-muted">
                            {WEEKDAYS[weekday]}
                        </span>
                        {row.map((count, h) => (
                            <span
                                key={h}
                                data-presence={count}
                                className={`h-4 rounded-xs ${level(count, peak)}`}
                            />
                        ))}
                    </div>
                ))}
                <span />
                {[0, 6, 12, 18].map((h) => (
                    <span
                        key={h}
                        className="col-span-6 type-secondary text-text-muted"
                    >
                        {hour(h)}
                    </span>
                ))}
            </div>
            <p className="type-secondary text-text-muted">
                {summary}. Last 90 days, in your local time.
            </p>
        </div>
    );
}
