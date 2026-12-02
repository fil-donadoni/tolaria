// PROTOTYPE (throwaway) — the home's Decks section, `?decks=0|A|B`, branch
// prototype/board-ground. Question: a Format is ALWAYS chosen first, so the
// shelf never mixes formats and Limited event decks never flood "Your decks".
//   A  format bar on top (phase.rs-like): chips with counts, a line saying
//      what is shown, a wrapping grid of wide art tiles
//   B  format rail on the left (Arena-like), the grid on the right
// Limited decks live in their own place: a link with their count.
import { useState } from "react";
import { FORMAT_IDS, FORMAT_RULES, type FormatId } from "@convex/formats";
import type { LobbyDeck } from "~/lib/deckTypes";
import { homeDecks } from "~/lib/lobbyHome";
import { Button } from "~/components/ui/button";
import DecksProtoTile from "./decks-proto-tile";
import type { DecksVariant } from "./lobby-proto-params";

type DecksProtoProps = {
    variant: DecksVariant;
    decks: readonly LobbyDeck[];
    onOpen: (presetId: string) => void;
    onNew: (format: FormatId) => void;
};

const FORMATS = FORMAT_IDS.filter((f) => f !== "limited");
const LABEL =
    "text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted";

export default function DecksProto({
    variant,
    decks,
    onOpen,
    onNew,
}: DecksProtoProps) {
    const mineIn = (f: FormatId) =>
        decks.filter((d) => d.format === f && d.kind === "user").length;
    const presetsIn = (f: FormatId) =>
        decks.filter((d) => d.format === f && d.kind !== "user").length;
    const [format, setFormat] = useState<FormatId>(
        () => [...FORMATS].sort((a, b) => mineIn(b) - mineIn(a))[0]
    );
    const [query, setQuery] = useState("");
    const { mine, presets } = homeDecks(decks, format, query);
    const limited = decks.filter((d) => d.format === "limited").length;
    const rail = variant === "B";

    const picker = (
        <div
            role="radiogroup"
            aria-label="Format"
            className={
                rail
                    ? "flex w-48 shrink-0 flex-col gap-1"
                    : "flex flex-wrap gap-1.5"
            }
        >
            {FORMATS.map((f) => {
                const on = f === format;
                return (
                    <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setFormat(f)}
                        className={`flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm font-semibold transition ${
                            on
                                ? "border-parchment bg-parchment text-surface-base"
                                : "border-[var(--hairline-strong)] text-parchment hover:bg-white/10"
                        }`}
                    >
                        {FORMAT_RULES[f].label}
                        <span
                            className="text-xs font-medium tabular-nums opacity-70"
                            title={`${mineIn(f)} of yours + ${presetsIn(f)} presets`}
                        >
                            {mineIn(f)} + {presetsIn(f)}
                        </span>
                    </button>
                );
            })}
            <a
                href="/limited/decks"
                className={`flex items-center justify-between gap-3 rounded-md border border-dashed border-[var(--hairline-strong)] px-3 py-2 text-sm text-text-muted hover:text-parchment ${rail ? "mt-2" : ""}`}
            >
                Limited decks →
                <span className="text-xs tabular-nums">{limited}</span>
            </a>
        </div>
    );

    const group = (title: string, entries: typeof mine) =>
        entries.length === 0 ? null : (
            <div className="flex flex-col gap-2">
                <h3 className={LABEL}>
                    {title} · {entries.length}
                </h3>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                    {entries.map((e) => (
                        <DecksProtoTile
                            key={e.deck.presetId}
                            entry={e}
                            onOpen={onOpen}
                        />
                    ))}
                </div>
            </div>
        );

    const shelf = (
        <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="flex items-center gap-2">
                <input
                    type="search"
                    aria-label="Search decks or cards"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${FORMAT_RULES[format].label} decks or a card name…`}
                    className="input-field min-w-0 flex-1 px-3 py-2 text-sm"
                />
                <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onNew(format)}
                >
                    + New {FORMAT_RULES[format].label} deck
                </Button>
            </div>
            {mine.length === 0 && presets.length === 0 ? (
                <div className="flex h-40 items-center justify-center text-sm text-text-muted">
                    {query
                        ? `No ${FORMAT_RULES[format].label} deck matches "${query}".`
                        : `No ${FORMAT_RULES[format].label} decks yet.`}
                </div>
            ) : (
                <>
                    {group("Your decks", mine)}
                    {group("Presets", presets)}
                </>
            )}
        </div>
    );

    return (
        <section
            data-home-section="decks"
            data-decks-proto={variant}
            className="flex flex-col gap-3"
        >
            <h2 className={LABEL}>Decks</h2>
            {rail ? (
                <div className="flex items-start gap-5">
                    {picker}
                    {shelf}
                </div>
            ) : (
                <>
                    {picker}
                    {shelf}
                </>
            )}
        </section>
    );
}
