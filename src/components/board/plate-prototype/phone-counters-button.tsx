// PROTOTYPE (throwaway) — variant C's counters affordance: no portrait, just a
// 44 px button carrying the count. `overlay` lays it transparently over a cell
// that already exists (the bar's life tab), so only the badge is drawn.
import { Layers } from "lucide-react";

type PhoneCountersButtonProps = {
    count: number;
    label: string;
    overlay?: boolean;
    onOpen: () => void;
    style: React.CSSProperties;
};

export default function PhoneCountersButton({
    count,
    label,
    overlay = false,
    onOpen,
    style,
}: PhoneCountersButtonProps) {
    return (
        <button
            type="button"
            data-phone-counters-button
            aria-label={label}
            onClick={onOpen}
            className={`fixed z-[46] flex min-h-11 min-w-11 items-center justify-center ${overlay ? "" : "rounded-full border border-[var(--hairline-strong)] bg-surface shadow-[0_6px_14px_rgba(0,0,0,0.7)]"}`}
            style={style}
        >
            {overlay ? (
                // the cell's life number fills it edge to edge: the count
                // takes the one free corner, top-right
                <span className="absolute right-0.5 top-0.5 flex size-[13px] items-center justify-center rounded-full bg-[#efe9da] text-[9px] font-bold leading-none text-[#0b0d11]">
                    {count}
                </span>
            ) : (
                <span className="flex items-center gap-1 text-xs font-semibold text-text-primary">
                    <Layers className="size-3.5" />
                    {count}
                </span>
            )}
        </button>
    );
}
