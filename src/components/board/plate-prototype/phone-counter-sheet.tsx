// PROTOTYPE (throwaway) — the phone's answer to the desktop counter tooltip.
// A phone has no hover, so a tooltip never opens: a tap on the seat opens this
// sheet instead, one 48 px row per counter with its icon, value and the same
// sentence the desktop tooltip says. Portrait: a bottom sheet over the bar.
// Landscape: a panel beside the left rail. Tap outside or × to close.
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import type { CounterSpecimen } from "./counter-specimens";

export type SheetSeat = {
    id: string;
    name: string;
    life: number;
    hue: string;
    counters: CounterSpecimen[];
};

type PhoneCounterSheetProps = {
    seats: SheetSeat[];
    landscape: boolean;
    onClose: () => void;
};

export default function PhoneCounterSheet({
    seats,
    landscape,
    onClose,
}: PhoneCounterSheetProps) {
    return createPortal(
        <div
            data-phone-counter-sheet
            className={`fixed inset-0 z-[2100] flex bg-black/55 ${landscape ? "items-center justify-start pl-[4.5rem]" : "items-end"}`}
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-label="Counters"
                className={`flex max-h-[85vh] flex-col overflow-y-auto border border-[var(--hairline-strong)] bg-surface shadow-[0_-12px_40px_rgba(0,0,0,0.7)] ${landscape ? "w-[min(26rem,60vw)] rounded-lg" : "w-full rounded-t-xl pb-[env(safe-area-inset-bottom)]"}`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between pl-4">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
                        Counters
                    </span>
                    <button
                        type="button"
                        aria-label="Close"
                        onClick={onClose}
                        className="flex size-11 items-center justify-center text-text-secondary"
                    >
                        <X className="size-5" />
                    </button>
                </div>
                {seats.map((s) => (
                    <section key={s.id} className="px-4 pb-3">
                        <div className="flex items-baseline gap-2 border-b border-[var(--hairline)] pb-1.5">
                            <span
                                className="size-2 self-center rounded-full"
                                style={{ background: s.hue }}
                            />
                            <span className="truncate text-sm font-semibold text-text-primary">
                                {s.name}
                            </span>
                            <span className="ml-auto text-sm tabular-nums text-text-secondary">
                                life {s.life}
                            </span>
                        </div>
                        {s.counters.map((c) => (
                            <div
                                key={c.tip}
                                className="flex min-h-12 items-center gap-3 border-b border-[var(--hairline)] last:border-b-0"
                            >
                                <span className="flex h-7 w-[4.5rem] shrink-0 items-center justify-center gap-1 rounded-full border border-[var(--hairline-strong)] px-2 text-xs font-semibold text-text-primary">
                                    <c.icon className="size-3.5" />
                                    {c.n}
                                </span>
                                <span className="text-sm leading-snug text-text-secondary">
                                    {c.tip}
                                </span>
                            </div>
                        ))}
                    </section>
                ))}
            </div>
        </div>,
        document.body
    );
}
