// PROTOTYPE (throwaway) — class recipes of the PROPOSED unified components,
// wearing the style-PRD treatment (top-lit relief, press response). Never
// copied into production: the tickets rebuild these on the shared components.
export const BTN =
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-[transform,filter,box-shadow] duration-100 hover:-translate-y-px hover:brightness-110 active:translate-y-px active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:pointer-events-none disabled:opacity-40 disabled:shadow-none";
export const TONE = {
    primary:
        "bg-[#efe9da] text-[#14161a] shadow-[inset_0_1px_0_rgba(255,255,255,0.7),inset_0_-2px_0_rgba(0,0,0,0.2),0_4px_10px_rgba(0,0,0,0.45)]",
    secondary:
        "border border-[var(--hairline-strong)] bg-white/[0.05] text-[#efe9da] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.4)]",
    ghost: "text-[#efe9da]/85 hover:bg-white/10",
    destructive:
        "border border-[#fb7185]/60 bg-[#fb7185]/10 text-[#fda4af] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]",
} as const;
export const SIZE = {
    small: "h-8 px-3 text-xs",
    regular: "h-10 px-4 text-sm",
    large: "h-12 px-5 text-base",
} as const;
export const SQUARE = {
    small: "size-8",
    regular: "size-10",
    large: "size-12",
} as const;
export const KBD =
    "rounded border border-current/30 px-1.5 text-[11px] font-semibold opacity-70";
export const SURFACE =
    "rounded-lg border border-[var(--hairline-strong)] bg-surface bg-[linear-gradient(180deg,rgba(255,255,255,0.05),transparent_40%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_14px_30px_-12px_rgba(0,0,0,0.85)]";
export const TEXT_STEPS = [
    [
        "Display 20",
        "text-5xl font-semibold tabular-nums leading-none",
        "48 px — life, result, die",
    ],
    ["Page title", "text-3xl font-semibold", "30 px"],
    ["Section title", "text-xl font-semibold", "20 px"],
    ["Panel title", "text-base font-semibold", "16 px"],
    ["Body", "text-sm", "14 px"],
    ["Secondary", "text-xs text-text-muted", "12 px"],
    [
        "Label",
        "text-[11px] font-semibold uppercase tracking-[0.14em] text-text-muted",
        "11 px, uppercase only",
    ],
] as const;
