// PROTOTYPE (throwaway) — the component gallery, `/design-system?gallery=1`,
// branch prototype/board-ground (issue #11664). Question: is the unified form
// of each shared component, decided in words in the structure PRD, right once
// SEEN — and wearing the style PRD's relief and press response?
// Left: what the shared component offers today (rendered live) plus samples of
// hand-made look-alikes found in the app. Right: the proposed single form with
// its allowed variants. Rows carry a letter so the owner can rule on each.
import { useState } from "react";
import {
    Bug,
    Check,
    ChevronDown,
    FastForward,
    Loader2,
    Settings,
    Trash2,
    X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import EmptyState from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import {
    BTN,
    KBD,
    SIZE,
    SQUARE,
    SURFACE,
    TEXT_STEPS,
    TONE,
} from "./gallery-recipes";
import ManaSymbol from "~/components/cards/mana-symbol";
import GalleryRow from "./gallery-row";

const TONES = ["primary", "secondary", "ghost", "destructive"] as const;
const SIZES = ["small", "regular", "large"] as const;
const FORMATS = ["Freeform", "Old School (93/94)", "Premodern", "Modern"];
const DECK_ROWS = [
    ["Mono-Green Stompy", 60, ["G"], 3, false],
    ["Reanimator", 58, ["U", "B"], 6, true],
    ["Five-Colour Control", 60, ["W", "U", "B", "R", "G"], 1, false],
    ["Burn", 60, ["R"], 5, false],
    ["Esper Stoneblade", 61, ["W", "U", "B"], 2, false],
] as const;
const WRAP = "flex flex-wrap items-center gap-2";
const CAP = "w-20 text-xs text-text-muted";
const BANNERS = {
    danger: ["#fb7185", "Could not save the deck. Try again."],
    info: ["#efe9da88", "Sideboarding opens after this game."],
    prominent: ["#efe9da", "You have a game in progress."],
    success: ["#34d399", "Deck saved."],
} as const;

export default function GalleryProto() {
    const [tab, setTab] = useState("Decks");
    const [seg, setSeg] = useState("Grid");
    const [sw, setSw] = useState(true);
    const [radio, setRadio] = useState("Bo1");
    const [val, setVal] = useState(60);
    const [open, setOpen] = useState(true);
    const [fmt, setFmt] = useState("Premodern");
    const pips = (cols: readonly string[], cls: string) => (
        <span className={`flex shrink-0 gap-0.5 ${cls}`}>
            {cols.map((c) => (
                <ManaSymbol key={c} symbol={c} className="size-4" />
            ))}
        </span>
    );
    const dialog = (w: string, label: string) => (
        <div className={`${SURFACE} flex flex-col`} style={{ width: w }}>
            <div className="flex items-center justify-between px-4 pt-3">
                <span className="text-base font-semibold text-parchment">
                    {label}
                </span>
                <button
                    type="button"
                    aria-label="Close"
                    className={`${BTN} ${TONE.ghost} ${SQUARE.small}`}
                >
                    <X className="size-4" />
                </button>
            </div>
            <div className="px-4 pb-5 pt-2 text-sm text-text-muted">
                Body scrolls here; the footer below never moves.
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-[var(--hairline)] px-4 py-3">
                <button
                    type="button"
                    className={`${BTN} ${TONE.secondary} ${SIZE.regular}`}
                >
                    Cancel
                </button>
                <button
                    type="button"
                    className={`${BTN} ${TONE.primary} ${SIZE.regular}`}
                >
                    Confirm
                </button>
            </div>
        </div>
    );

    return (
        <div className="relative flex-1 bg-surface-base text-text">
            <div className="mx-auto max-w-7xl px-6 py-10">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ffe45c]">
                    prototype — component gallery (issue #11664)
                </p>
                <h1 className="mt-1 text-3xl font-semibold text-parchment">
                    One form per component
                </h1>
                <p className="mt-2 max-w-3xl text-sm text-text-muted">
                    Left: today. Right: the proposed single form, with the
                    relief and press response chosen for the board. Rule on each
                    lettered row: keep, or say what changes.
                </p>

                <GalleryRow
                    id="A"
                    title="Button"
                    rule="Four tones, three sizes, one radius. No pill shape. The link tone becomes a real link. Regular is today's small, the size most of the app already uses."
                    todayNote="The shared button: 5 tones × 4 text sizes (20 combinations) plus 3 icon sizes. Around it, about 90 hand-made buttons — the last three samples are from the lobby and the deck pages."
                    today={
                        <>
                            {(
                                [
                                    "primary",
                                    "secondary",
                                    "destructive",
                                    "ghost",
                                    "link",
                                ] as const
                            ).map((v) => (
                                <div key={v} className={WRAP}>
                                    <span className={CAP}>{v}</span>
                                    {(
                                        ["xs", "sm", "default", "lg"] as const
                                    ).map((s) => (
                                        <Button key={s} variant={v} size={s}>
                                            {s}
                                        </Button>
                                    ))}
                                </div>
                            ))}
                            <div className={WRAP}>
                                <span className={CAP}>hand-made</span>
                                <button
                                    type="button"
                                    className="rounded-sm bg-parchment px-3 py-1.5 text-sm font-semibold text-surface-base"
                                >
                                    Play again →
                                </button>
                                <button
                                    type="button"
                                    className="rounded-full border border-border-strong px-3 py-1 text-xs text-parchment"
                                >
                                    Pill filter
                                </button>
                                <button
                                    type="button"
                                    className="text-sm text-text-muted underline"
                                >
                                    change setup
                                </button>
                            </div>
                        </>
                    }
                    proposed={
                        <>
                            {TONES.map((t) => (
                                <div key={t} className={WRAP}>
                                    <span className={CAP}>{t}</span>
                                    {SIZES.map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            className={`${BTN} ${TONE[t]} ${SIZE[s]}`}
                                        >
                                            {t === "destructive"
                                                ? "Concede"
                                                : "Save deck"}
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        disabled
                                        className={`${BTN} ${TONE[t]} ${SIZE.regular}`}
                                    >
                                        Disabled
                                    </button>
                                </div>
                            ))}
                            <div className={WRAP}>
                                <span className={CAP}>with key</span>
                                <button
                                    type="button"
                                    className={`${BTN} ${TONE.primary} ${SIZE.large}`}
                                >
                                    Pass <kbd className={KBD}>Space</kbd>
                                </button>
                                <button
                                    type="button"
                                    className={`${BTN} ${TONE.secondary} ${SIZE.regular}`}
                                >
                                    Look at the board{" "}
                                    <kbd className={KBD}>C</kbd>
                                </button>
                                <span className={CAP}>busy</span>
                                <button
                                    type="button"
                                    className={`${BTN} ${TONE.primary} ${SIZE.regular}`}
                                >
                                    <Loader2 className="size-4 animate-spin" />
                                    Saving
                                </button>
                                <a
                                    href="#g-A"
                                    className="text-sm text-[#efe9da] underline underline-offset-4"
                                >
                                    a real link
                                </a>
                            </div>
                        </>
                    }
                />

                <GalleryRow
                    id="B"
                    title="Icon-only button and the close button"
                    rule="A square in the same three sizes, always with an instant tooltip. One close button everywhere: the X icon, ghost tone."
                    todayNote="Three icon sizes on the shared button; close is drawn as ✕, ×, an X icon or a 'Close' label depending on the surface."
                    today={
                        <div className={WRAP}>
                            {(["icon-xs", "icon-sm", "icon"] as const).map(
                                (s) => (
                                    <Button
                                        key={s}
                                        variant="secondary"
                                        size={s}
                                        aria-label="Settings"
                                    >
                                        <Settings />
                                    </Button>
                                )
                            )}
                            <span className="px-2 text-parchment">✕</span>
                            <span className="px-2 text-parchment">×</span>
                            <Button variant="ghost" size="sm">
                                Close
                            </Button>
                        </div>
                    }
                    proposed={
                        <div className={WRAP}>
                            {SIZES.map((s) => (
                                <button
                                    key={s}
                                    type="button"
                                    aria-label="Pass turn"
                                    className={`${BTN} ${TONE.secondary} ${SQUARE[s]}`}
                                >
                                    <FastForward className="size-4" />
                                </button>
                            ))}
                            <button
                                type="button"
                                aria-label="Report a bug"
                                className={`${BTN} ${TONE.ghost} ${SQUARE.regular}`}
                            >
                                <Bug className="size-5" />
                            </button>
                            <button
                                type="button"
                                aria-label="Delete"
                                className={`${BTN} ${TONE.destructive} ${SQUARE.regular}`}
                            >
                                <Trash2 className="size-4" />
                            </button>
                            <span className={CAP}>close →</span>
                            <button
                                type="button"
                                aria-label="Close"
                                className={`${BTN} ${TONE.ghost} ${SQUARE.small}`}
                            >
                                <X className="size-4" />
                            </button>
                        </div>
                    }
                />

                <GalleryRow
                    id="C"
                    title="Dialog"
                    rule="Two widths. Title and one close button on top; actions in a fixed footer, primary on the right. A forced choice has no close button."
                    todayNote="Not rendered here: the app has the shared modal, the game dialog and several bespoke frames, with actions left, centred or right depending on the surface."
                    today={
                        <p className="text-sm text-text-muted">
                            See sections 08 and 16 of the design-system page for
                            today's modals.
                        </p>
                    }
                    proposed={
                        <div className="flex flex-col gap-4">
                            {dialog("26rem", "Normal — 26rem")}
                            {dialog(
                                "100%",
                                "Wide — 44rem (shown at column width)"
                            )}
                        </div>
                    }
                />

                <GalleryRow
                    id="D"
                    title="Panel and sheet"
                    rule="One panel: two tones, three densities (they change the inner margin only). One sheet, from the side on a desktop and from the bottom on a phone, replaces three implementations and one bespoke."
                    todayNote="The shared panel in its two tones and three densities, rendered live. Eight bespoke frames elsewhere in the app do not use it (not shown)."
                    today={
                        <div className="grid grid-cols-3 gap-3">
                            {(["compact", "comfortable", "roomy"] as const).map(
                                (d, i) => (
                                    <Panel
                                        key={d}
                                        density={d}
                                        tone={i === 2 ? "accent" : "neutral"}
                                    >
                                        <div className="text-sm text-parchment">
                                            {d}
                                        </div>
                                        <div className="text-xs text-text-muted">
                                            {i === 2 ? "accent" : "neutral"}
                                        </div>
                                    </Panel>
                                )
                            )}
                        </div>
                    }
                    proposed={
                        <div className="flex flex-col gap-4">
                            <div className="grid grid-cols-3 gap-3">
                                {(
                                    [
                                        ["Compact", "p-2"],
                                        ["Regular", "p-3"],
                                        ["Roomy", "p-5"],
                                    ] as const
                                ).map(([n, pad], i) => (
                                    <div
                                        key={n}
                                        className={`${SURFACE} ${pad}`}
                                        style={
                                            i === 2
                                                ? {
                                                      borderColor: "#efe9da",
                                                      boxShadow:
                                                          "inset 0 2px 0 #efe9da, 0 14px 30px -12px rgba(0,0,0,.85), 0 0 22px -8px rgba(239,233,218,.35)",
                                                  }
                                                : undefined
                                        }
                                    >
                                        <div className="text-base font-semibold text-parchment">
                                            {n}
                                        </div>
                                        <div className="mt-1 text-xs text-text-muted">
                                            {i === 2
                                                ? "accent tone"
                                                : "neutral tone"}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                {(["side", "bottom"] as const).map((k) => (
                                    <div
                                        key={k}
                                        className="relative h-56 overflow-hidden rounded-lg border border-[var(--hairline)] bg-black/40"
                                    >
                                        <span className="absolute left-3 top-2 text-xs text-text-muted">
                                            {k === "side"
                                                ? "desktop — from the side"
                                                : "phone — from the bottom"}
                                        </span>
                                        <div
                                            className={`${SURFACE} absolute flex flex-col ${k === "side" ? "bottom-0 right-0 top-0 w-3/5 rounded-r-none" : "bottom-0 left-0 right-0 h-3/5 rounded-b-none"}`}
                                        >
                                            {k === "bottom" && (
                                                <span className="mx-auto mt-2 h-1 w-10 rounded-full bg-white/30" />
                                            )}
                                            <div className="flex items-center justify-between px-3 pt-2">
                                                <span className="text-base font-semibold text-parchment">
                                                    Graveyard
                                                </span>
                                                <button
                                                    type="button"
                                                    aria-label="Close"
                                                    className={`${BTN} ${TONE.ghost} ${SQUARE.small}`}
                                                >
                                                    <X className="size-4" />
                                                </button>
                                            </div>
                                            <div className="flex-1 px-3 py-2 text-xs text-text-muted">
                                                Content scrolls here.
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    }
                />

                <GalleryRow
                    id="E"
                    title="Banner"
                    rule="Four tones: danger, info, prominent, success. The unused neutral tone goes."
                    todayNote="The shared banner, five tones, rendered live."
                    today={
                        <div className="flex flex-col gap-2">
                            {(
                                [
                                    "danger",
                                    "info",
                                    "prominent",
                                    "success",
                                    "neutral",
                                ] as const
                            ).map((t) => (
                                <Banner key={t} tone={t}>
                                    {t} — a line of message text
                                </Banner>
                            ))}
                        </div>
                    }
                    proposed={
                        <div className="flex flex-col gap-2">
                            {(
                                Object.keys(BANNERS) as (keyof typeof BANNERS)[]
                            ).map((t) => (
                                <div
                                    key={t}
                                    className={`${SURFACE} flex items-center gap-3 px-3 py-2.5 text-sm text-parchment`}
                                    style={{
                                        borderLeft: `3px solid ${BANNERS[t][0]}`,
                                    }}
                                >
                                    <span
                                        className="size-2 rounded-full"
                                        style={{ background: BANNERS[t][0] }}
                                    />
                                    <span className="flex-1">
                                        {BANNERS[t][1]}
                                    </span>
                                    {t === "prominent" && (
                                        <button
                                            type="button"
                                            className={`${BTN} ${TONE.primary} ${SIZE.small}`}
                                        >
                                            Resume
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    }
                />

                <GalleryRow
                    id="F"
                    title="Tooltip"
                    rule="One tooltip. Instant on icon-only controls, 300 ms elsewhere. Every browser-native tooltip (about 181) migrates to it."
                    todayNote="Hover the sample: the browser's own tooltip, about a second late, unstyled, absent on touch."
                    today={
                        <div className={WRAP}>
                            <Button
                                variant="secondary"
                                size="icon"
                                title="Pass Turn"
                                aria-label="Pass Turn"
                            >
                                <FastForward />
                            </Button>
                            <span className="text-xs text-text-muted">
                                ← native tooltip
                            </span>
                        </div>
                    }
                    proposed={
                        <div className={`${WRAP} pt-8`}>
                            {(
                                [
                                    ["0ms", "Pass Turn", "instant"],
                                    ["300ms", "Sorts by mana value", "300 ms"],
                                ] as const
                            ).map(([delay, tip, cap]) => (
                                <span
                                    key={delay}
                                    className="group/t relative flex items-center gap-2"
                                >
                                    <button
                                        type="button"
                                        className={`${BTN} ${TONE.secondary} ${delay === "0ms" ? SQUARE.regular : SIZE.regular}`}
                                    >
                                        {delay === "0ms" ? (
                                            <FastForward className="size-4" />
                                        ) : (
                                            "Sort"
                                        )}
                                    </button>
                                    <span
                                        role="tooltip"
                                        className="pointer-events-none absolute bottom-full left-0 mb-2 whitespace-nowrap rounded-md border border-[var(--hairline-strong)] bg-black px-2 py-1 text-xs font-medium text-parchment opacity-0 shadow-[0_8px_20px_rgba(0,0,0,0.7)] transition-opacity group-hover/t:opacity-100"
                                        style={{ transitionDelay: delay }}
                                    >
                                        {tip}
                                    </span>
                                    <span className="mr-4 text-xs text-text-muted">
                                        {cap}
                                    </span>
                                </span>
                            ))}
                        </div>
                    }
                />

                <GalleryRow
                    id="G"
                    title="Badge"
                    rule="One badge on project tokens, three variants: status, count, on-card icon."
                    todayNote="The shared badge, six stock variants, rendered live; few of them use the project's colours."
                    today={
                        <div className={WRAP}>
                            {(
                                [
                                    "default",
                                    "secondary",
                                    "destructive",
                                    "outline",
                                    "ghost",
                                    "link",
                                ] as const
                            ).map((v) => (
                                <Badge key={v} variant={v}>
                                    {v}
                                </Badge>
                            ))}
                        </div>
                    }
                    proposed={
                        <div className={WRAP}>
                            <span className="rounded border border-[var(--hairline-strong)] bg-surface px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-parchment">
                                In progress
                            </span>
                            <span className="rounded border border-[#fb7185]/50 bg-[#fb7185]/10 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#fda4af]">
                                Not legal
                            </span>
                            <span className="flex h-6 min-w-6 items-center justify-center rounded-full border border-[var(--hairline-strong)] bg-black/80 px-1.5 text-xs font-bold tabular-nums text-[#efe9da]">
                                20
                            </span>
                            <span className="flex size-6 items-center justify-center rounded-full border border-[var(--hairline-strong)] bg-black/80 text-parchment">
                                <Check className="size-3.5" />
                            </span>
                        </div>
                    }
                />

                <GalleryRow
                    id="H"
                    title="Form controls, tabs and segmented choice"
                    rule="The shared accessible components for select, switch, slider, radio, checkbox; tabs for real tabs, the segmented control for a pill choice. No browser-native select."
                    todayNote="Input and checkbox are shared; the select is the browser's own; switch, slider, radio and tabs are hand-made four different ways."
                    today={
                        <div className="flex flex-col gap-3">
                            <Input placeholder="Search deck or card name…" />
                            <select className="input-field w-40 px-2 py-1 text-xs">
                                <option>All</option>
                                <option>Premodern</option>
                            </select>
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox defaultChecked /> Show presets
                            </label>
                        </div>
                    }
                    proposed={
                        <div className="flex flex-col gap-4">
                            <div className="flex gap-5 border-b border-[var(--hairline)]">
                                {["Decks", "Events", "History"].map((t) => (
                                    <button
                                        key={t}
                                        type="button"
                                        onClick={() => setTab(t)}
                                        className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${t === tab ? "border-[#efe9da] text-parchment" : "border-transparent text-text-muted hover:text-parchment"}`}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            <div className={WRAP}>
                                <div className="flex rounded-md border border-[var(--hairline-strong)] p-0.5">
                                    {["Grid", "List", "Stacks"].map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => setSeg(s)}
                                            className={`rounded px-3 py-1 text-xs font-semibold ${s === seg ? "bg-white/[0.16] text-[#efe9da] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]" : "text-text-muted hover:text-parchment"}`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                                <div className="relative">
                                    <button
                                        type="button"
                                        aria-haspopup="listbox"
                                        aria-expanded={open}
                                        onClick={() => setOpen(!open)}
                                        className="flex h-9 w-52 items-center justify-between rounded-md border border-[var(--hairline-strong)] bg-black/30 px-3 text-left text-sm text-[#efe9da] hover:border-[#efe9da]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                                    >
                                        {fmt}
                                        <ChevronDown
                                            className={`size-4 opacity-70 transition-transform ${open ? "rotate-180" : ""}`}
                                        />
                                    </button>
                                    {open && (
                                        <div
                                            role="listbox"
                                            className={`${SURFACE} absolute left-0 top-full z-10 mt-1 w-52 p-1`}
                                        >
                                            {FORMATS.map((f) => (
                                                <button
                                                    key={f}
                                                    type="button"
                                                    role="option"
                                                    aria-selected={f === fmt}
                                                    onClick={() => {
                                                        setFmt(f);
                                                        setOpen(false);
                                                    }}
                                                    className={`flex h-8 w-full items-center justify-between rounded px-2 text-left text-sm hover:bg-white/10 ${f === fmt ? "text-[#efe9da]" : "text-text-muted hover:text-[#efe9da]"}`}
                                                >
                                                    {f}
                                                    {f === fmt && (
                                                        <Check className="size-4" />
                                                    )}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className={`${WRAP} mt-36`}>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={sw}
                                    onClick={() => setSw(!sw)}
                                    className={`relative h-6 w-11 rounded-full transition-colors ${sw ? "bg-[#efe9da]" : "bg-white/15"}`}
                                >
                                    <span
                                        className={`absolute top-0.5 size-5 rounded-full shadow transition-all ${sw ? "left-[22px] bg-[#14161a]" : "left-0.5 bg-[#efe9da]"}`}
                                    />
                                </button>
                                <span className="text-sm">Auto-pass</span>
                                {["Bo1", "Bo3"].map((r) => (
                                    <button
                                        key={r}
                                        type="button"
                                        role="radio"
                                        aria-checked={r === radio}
                                        onClick={() => setRadio(r)}
                                        className="flex items-center gap-1.5 text-sm"
                                    >
                                        <span className="flex size-4 items-center justify-center rounded-full border border-[#efe9da]/70">
                                            {r === radio && (
                                                <span className="size-2 rounded-full bg-[#efe9da]" />
                                            )}
                                        </span>
                                        {r}
                                    </button>
                                ))}
                                <span className="flex size-4 items-center justify-center rounded border border-[#efe9da]/70 bg-[#efe9da] text-[#14161a]">
                                    <Check className="size-3" />
                                </span>
                                <span className="text-sm">Show presets</span>
                            </div>
                            <label className="flex items-center gap-3 text-sm">
                                Card size
                                <input
                                    type="range"
                                    value={val}
                                    onChange={(e) =>
                                        setVal(Number(e.target.value))
                                    }
                                    className="h-1 w-48 accent-[#efe9da]"
                                />
                                <span className="tabular-nums text-text-muted">
                                    {val}
                                </span>
                            </label>
                        </div>
                    }
                />

                <GalleryRow
                    id="I"
                    title="Text, radius, shadow"
                    rule="Six named text steps, nothing under 12 px except the 11 px uppercase label. Three radii. Three shadows."
                    todayNote="Not rendered here: sizes from 9 px up are in use, with several letter-spacings (see section 03)."
                    today={
                        <div className="flex flex-col gap-1">
                            <span className="text-[9px]">
                                9 px in use today
                            </span>
                            <span className="text-[10px] uppercase tracking-[0.16em]">
                                10 px label in use today
                            </span>
                        </div>
                    }
                    proposed={
                        <div className="flex flex-col gap-5">
                            <div className="flex flex-col gap-1.5">
                                {TEXT_STEPS.map(([n, cls, px]) => (
                                    <div
                                        key={n}
                                        className="flex items-baseline justify-between gap-4"
                                    >
                                        <span className={cls}>{n}</span>
                                        <span className="text-xs text-text-muted">
                                            {px}
                                        </span>
                                    </div>
                                ))}
                            </div>
                            <div className={WRAP}>
                                {(
                                    [
                                        ["control", "rounded-md"],
                                        ["panel", "rounded-lg"],
                                        ["round", "rounded-full"],
                                    ] as const
                                ).map(([n, r]) => (
                                    <div
                                        key={n}
                                        className={`flex size-16 items-center justify-center border border-[var(--hairline-strong)] bg-surface text-xs ${r}`}
                                    >
                                        {n}
                                    </div>
                                ))}
                                {(
                                    [
                                        [
                                            "resting",
                                            "0 3px 8px rgba(0,0,0,.45)",
                                        ],
                                        [
                                            "raised",
                                            "0 14px 30px -12px rgba(0,0,0,.85)",
                                        ],
                                        [
                                            "floating",
                                            "0 26px 60px -12px rgba(0,0,0,.95)",
                                        ],
                                    ] as const
                                ).map(([n, sh]) => (
                                    <div
                                        key={n}
                                        className="ml-3 flex h-16 w-20 items-center justify-center rounded-lg border border-[var(--hairline)] bg-surface text-xs"
                                        style={{
                                            boxShadow: `inset 0 1px 0 rgba(255,255,255,.12), ${sh}`,
                                        }}
                                    >
                                        {n}
                                    </div>
                                ))}
                            </div>
                        </div>
                    }
                />

                <GalleryRow
                    id="J"
                    title="Menu"
                    rule="One menu row for the dropdown, the context menu and the select list: optional icon, label, optional shortcut, a separator, a destructive item. On a phone a menu opens as the bottom sheet."
                    todayNote="Not rendered here: dropdown, context menu and popover lists each draw their own row today."
                    today={
                        <p className="text-sm text-text-muted">
                            Right-click a deck tile in the lobby, or a permanent
                            on the board, for today's menus.
                        </p>
                    }
                    proposed={
                        <div className={`${SURFACE} w-64 p-1`}>
                            {(
                                [
                                    [Settings, "Edit deck", "E"],
                                    [Check, "Set as featured", ""],
                                    [FastForward, "Play with this deck", "P"],
                                ] as const
                            ).map(([Icon, label, key]) => (
                                <button
                                    key={label}
                                    type="button"
                                    className="flex h-8 w-full items-center gap-2 rounded px-2 text-left text-sm text-[#efe9da] hover:bg-white/10"
                                >
                                    <Icon className="size-4 opacity-70" />
                                    <span className="flex-1">{label}</span>
                                    {key && <kbd className={KBD}>{key}</kbd>}
                                </button>
                            ))}
                            <div className="my-1 h-px bg-[var(--hairline)]" />
                            <button
                                type="button"
                                className="flex h-8 w-full items-center gap-2 rounded px-2 text-left text-sm text-[#fda4af] hover:bg-[#fb7185]/15"
                            >
                                <Trash2 className="size-4" />
                                <span className="flex-1">Delete deck</span>
                            </button>
                        </div>
                    }
                />

                <GalleryRow
                    id="K"
                    title="Deck tile"
                    rule="One deck tile in two shapes: shelf (art on top) and row (art on the left). Same content in both: art, colours, name, card count, legality."
                    todayNote="Not rendered here: four deck tiles exist (home shelf, deck list, setup picker, limited archive). The lobby prototype shows the shelf shape live."
                    today={
                        <p className="text-sm text-text-muted">
                            See the Decks section of the lobby for today's tile.
                        </p>
                    }
                    proposed={
                        <div className="flex flex-col gap-5">
                            <div className="flex items-start gap-4">
                                <div
                                    className={`${SURFACE} relative w-56 overflow-hidden`}
                                >
                                    <img
                                        src="/img/lobby-bg/03.webp"
                                        alt=""
                                        className="aspect-[16/9] w-full object-cover"
                                    />
                                    {pips(
                                        ["G"],
                                        "absolute right-2 top-2 rounded-full bg-black/70 px-1.5 py-1"
                                    )}
                                    <div className="px-3 pb-2.5 pt-2">
                                        <div className="truncate text-base font-semibold text-parchment">
                                            Mono-Green Stompy
                                        </div>
                                        <div className="text-xs text-text-muted">
                                            60 cards
                                        </div>
                                    </div>
                                </div>
                                <p className="max-w-xs text-xs text-text-muted">
                                    Shelf shape: colours sit over the art, top
                                    right — the same in both alternatives. The
                                    choice below is only about the ROW shape.
                                </p>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                {(["A", "B"] as const).map((alt) => (
                                    <div
                                        key={alt}
                                        className="flex flex-col gap-2"
                                    >
                                        <div className="text-xs font-semibold text-[#ffe45c]">
                                            {alt === "A"
                                                ? "A — colours over the art"
                                                : "B — colours beside the name, in a column"}
                                        </div>
                                        {DECK_ROWS.map(
                                            ([n, c, cols, art, bad]) => (
                                                <div
                                                    key={n}
                                                    className={`${SURFACE} flex items-center gap-3 overflow-hidden pr-3`}
                                                >
                                                    <div className="relative shrink-0">
                                                        <img
                                                            src={`/img/lobby-bg/0${art}.webp`}
                                                            alt=""
                                                            className="h-14 w-24 object-cover"
                                                        />
                                                        {alt === "A" &&
                                                            pips(
                                                                cols,
                                                                "absolute right-1 top-1 rounded-full bg-black/70 px-1 py-0.5"
                                                            )}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="truncate text-sm font-semibold text-parchment">
                                                            {n}
                                                        </div>
                                                        <div className="text-xs text-text-muted">
                                                            {c} cards
                                                            {bad && (
                                                                <span className="text-[#fda4af]">
                                                                    {" "}
                                                                    · Not legal
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {alt === "B" &&
                                                        pips(cols, "")}
                                                </div>
                                            )
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    }
                />

                <GalleryRow
                    id="L"
                    title="Empty, loading, error"
                    rule="Three states, one look each. Empty: centred title, one line of hint, at most one action. Loading: grey placeholders in the shape of what will arrive, one spinner. Error: what failed and a retry."
                    todayNote="The shared empty state, rendered live. Loading and error are hand-written per page today."
                    today={
                        <EmptyState
                            message="No decks yet"
                            description="Create one to start playing."
                        />
                    }
                    proposed={
                        <div className="grid grid-cols-3 gap-3">
                            <div
                                className={`${SURFACE} flex h-44 flex-col items-center justify-center gap-2 p-3 text-center`}
                            >
                                <div className="text-base font-semibold text-parchment">
                                    No Modern decks yet
                                </div>
                                <div className="text-xs text-text-muted">
                                    Build one, or start from a preset.
                                </div>
                                <button
                                    type="button"
                                    className={`${BTN} ${TONE.primary} ${SIZE.small} mt-1`}
                                >
                                    + New deck
                                </button>
                            </div>
                            <div
                                className={`${SURFACE} flex h-44 flex-col gap-2 p-3`}
                            >
                                <div className="h-20 animate-pulse rounded bg-white/10" />
                                <div className="h-3 w-2/3 animate-pulse rounded bg-white/10" />
                                <div className="h-3 w-1/3 animate-pulse rounded bg-white/10" />
                                <div className="mt-auto flex items-center gap-2 text-xs text-text-muted">
                                    <Loader2 className="size-4 animate-spin" />
                                    Loading decks
                                </div>
                            </div>
                            <div
                                className={`${SURFACE} flex h-44 flex-col items-center justify-center gap-2 p-3 text-center`}
                                style={{ borderColor: "#fb718580" }}
                            >
                                <div className="text-base font-semibold text-parchment">
                                    Could not load your decks
                                </div>
                                <div className="text-xs text-text-muted">
                                    The connection dropped.
                                </div>
                                <button
                                    type="button"
                                    className={`${BTN} ${TONE.secondary} ${SIZE.small} mt-1`}
                                >
                                    Try again
                                </button>
                            </div>
                        </div>
                    }
                />
            </div>
        </div>
    );
}
