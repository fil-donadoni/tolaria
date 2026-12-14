// PROTOTYPE (throwaway) — one seat's ring on a phone (`?phone=A|B`). The whole
// box is ONE button (≥ 44 px both ways): a tap opens that seat's counters.
//   life "inside": the number sits on the darkened portrait (A: compact)
//   life "below":  a pill hooked under the ring (B: the desktop medallion,
//                  shrunk)
// The small badge top-right is how many counters the seat has: it tells the
// player there is something to open, it is not itself a target.
type PhoneRingProps = {
    art: string;
    name: string;
    life: number;
    /** whose turn it is: the ring lights in the seat's colour */
    lit: boolean;
    hue: string;
    counters: number;
    lifeAt: "inside" | "below";
    /** ring diameter in px */
    size: number;
    onOpen: () => void;
    style: React.CSSProperties;
};

export default function PhoneRing({
    art,
    name,
    life,
    lit,
    hue,
    counters,
    lifeAt,
    size,
    onOpen,
    style,
}: PhoneRingProps) {
    const ring = lit ? hue : "rgba(239,233,218,0.35)";
    return (
        <button
            type="button"
            data-phone-ring
            aria-label={`${name}: life ${life}, ${counters} counters`}
            onClick={onOpen}
            className="fixed z-[46] flex min-h-11 min-w-11 flex-col items-center"
            style={style}
        >
            <span
                className="relative block rounded-full p-[2px]"
                style={{
                    width: size,
                    height: size,
                    background: `conic-gradient(from 210deg, ${ring}, rgba(239,233,218,0.12), ${ring})`,
                    boxShadow: `0 8px 18px -6px rgba(0,0,0,0.85)${lit ? `, 0 0 14px ${hue}88` : ""}`,
                    transition: "box-shadow 600ms ease",
                }}
            >
                <img
                    src={art}
                    alt=""
                    className="size-full rounded-full border-2 border-[#0b0d11] object-cover"
                />
                {lifeAt === "inside" && (
                    <span className="absolute inset-[2px] flex items-end justify-center rounded-full bg-gradient-to-t from-black/85 via-black/40 to-transparent pb-[3px] text-[15px] font-semibold leading-none tabular-nums text-text-primary [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]">
                        {life}
                    </span>
                )}
                {counters > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-[var(--hairline-strong)] bg-surface px-1 text-[10px] font-bold leading-none text-text-primary">
                        {counters}
                    </span>
                )}
            </span>
            {lifeAt === "below" && (
                <span
                    className="relative z-10 -mt-2.5 flex h-6 min-w-[38px] items-center justify-center rounded-full bg-surface px-2 text-base font-semibold tabular-nums text-text-primary"
                    style={{
                        border: `1px solid ${ring}`,
                        boxShadow:
                            "inset 0 1px 0 rgba(255,255,255,0.14), 0 4px 10px rgba(0,0,0,0.7)",
                    }}
                >
                    {life}
                </span>
            )}
        </button>
    );
}
