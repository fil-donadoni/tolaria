// The setup flow's deck grid (PRD #5334 stories 29–37, issue #5341), shared
// by step 4 (your deck) and step 5 (the Bot's or second seat's deck): the
// decks the Match Format admits, searchable by deck or card name, grouped
// Your decks / Presets. Under Freeform a Format select narrows "every deck".
// Under Limited the player's decks group by Limited Origin, filterable by one
// (issue #5394). Step 5 passes `mirror`, an always-admitted choice above the grid.
// An admin's setup also lists other players' Limited decks, in their own section
// that grows by "Load more".
import { useState } from "react";
import { FORMAT_LABELS, type FormatId } from "@convex/formats";
import type { LobbyDeck, UserLobbyDeck } from "~/lib/deckTypes";
import {
    deckGrid,
    freeformFormatOptions,
    groupByLimitedOrigin,
    limitedOriginOptions,
    originNarrows,
    type DeckGridFormat,
    type DeckGridOrigin,
} from "~/lib/matchSetupDeckGrid";
import { IMPORT_EXCLUDED_FORMATS } from "~/lib/matchSetupImportFormats";
import { Button } from "~/components/ui/button";
import DeckGridSection from "./deck-grid-section";
import ImportDeckAction from "./import-deck-action";
import SetupChoice from "./setup-choice";
import SelectField from "~/components/ui/select-field";
import { Input } from "~/components/ui/input";

export default function DeckGrid({
    decks,
    matchFormat,
    selectedId,
    onSelect,
    onImported,
    mirror,
    onLoadMoreArchived,
}: {
    decks: readonly LobbyDeck[];
    matchFormat: FormatId;
    /** The selected deck's id; `null` when none is (or Mirror is). */
    selectedId: string | null;
    onSelect: (presetId: string) => void;
    /** A deck the strict import just saved — the step selects it. */
    onImported: (deck: UserLobbyDeck) => void;
    mirror?: { selected: boolean; onSelect: () => void };
    /** Fetches the next page of archived decks; absent when there is none. */
    onLoadMoreArchived?: () => void;
}) {
    const [query, setQuery] = useState("");
    const [chosenFormat, setFormat] = useState<DeckGridFormat>("all");
    const [chosenOrigin, setOrigin] = useState<DeckGridOrigin>("all");
    const freeform = matchFormat === "freeform";
    const limited = matchFormat === "limited";
    const formatOptions = freeformFormatOptions(decks);
    // A Format whose last deck went away falls back to every Format rather
    // than leaving the select on an option it no longer lists.
    const format =
        chosenFormat !== "all" && formatOptions.includes(chosenFormat)
            ? chosenFormat
            : "all";
    // Under Freeform the origin select lives only while the Deck Format is
    // Limited; leaving it drops the narrowing.
    const showOrigin = originNarrows(matchFormat, format);
    const originOptions = limitedOriginOptions(decks, matchFormat);
    // Same fall-back as the Format select: a vanished origin reads as "all".
    const origin =
        showOrigin &&
        chosenOrigin !== "all" &&
        originOptions.some((o) => o.key === chosenOrigin)
            ? chosenOrigin
            : "all";
    const admitted = deckGrid(decks, matchFormat, "");
    const empty =
        admitted.mine.length +
            admitted.presets.length +
            admitted.archived.length ===
        0;
    const grid = deckGrid(decks, matchFormat, query, format, origin);
    const shown = grid.mine.length + grid.presets.length + grid.archived.length;

    return (
        <div className="flex flex-col gap-3">
            {mirror && (
                <div className="flex">
                    <SetupChoice
                        title="Mirror"
                        seam="mirror"
                        hint="Plays your deck — always admitted"
                        selected={mirror.selected}
                        onSelect={mirror.onSelect}
                    />
                </div>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                {freeform && (
                    <SelectField<DeckGridFormat>
                        aria-label="Deck Format"
                        value={format}
                        onValueChange={(next) => {
                            setFormat(next);
                            setOrigin("all");
                        }}
                        options={[
                            { value: "all", label: "All Formats" },
                            ...formatOptions.map((f) => ({
                                value: f,
                                label: FORMAT_LABELS[f],
                            })),
                        ]}
                        className="sm:w-auto"
                    />
                )}
                {showOrigin && originOptions.length > 0 && (
                    <SelectField
                        aria-label="Limited Origin"
                        value={origin}
                        onValueChange={setOrigin}
                        options={[
                            { value: "all", label: "All origins" },
                            ...originOptions.map((o) => ({
                                value: o.key,
                                label: o.label,
                            })),
                        ]}
                        className="sm:w-auto"
                    />
                )}
                <Input
                    type="search"
                    aria-label="Search decks"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search deck or card name"
                    className="sm:flex-1"
                />
                {!IMPORT_EXCLUDED_FORMATS.includes(matchFormat) && (
                    <ImportDeckAction
                        matchFormat={matchFormat}
                        onImported={onImported}
                    />
                )}
            </div>
            {limited ? (
                groupByLimitedOrigin(grid.mine).map((group) => (
                    <DeckGridSection
                        key={group.origin ?? "unclassified"}
                        title={group.label}
                        entries={group.entries}
                        selectedId={selectedId}
                        showFormat={false}
                        onSelect={onSelect}
                    />
                ))
            ) : (
                <DeckGridSection
                    title="Your decks"
                    entries={grid.mine}
                    selectedId={selectedId}
                    showFormat={freeform}
                    onSelect={onSelect}
                />
            )}
            <DeckGridSection
                title="Presets"
                entries={grid.presets}
                selectedId={selectedId}
                showFormat={freeform}
                onSelect={onSelect}
            />
            <DeckGridSection
                title="Other players' archived decks"
                entries={grid.archived}
                selectedId={selectedId}
                showFormat={false}
                onSelect={onSelect}
            />
            {onLoadMoreArchived && (
                <div>
                    <Button
                        size="large"
                        variant="secondary"
                        onClick={onLoadMoreArchived}
                    >
                        Load more archived decks
                    </Button>
                </div>
            )}
            {shown === 0 && (
                <p className="rounded-sm border border-dashed border-[var(--hairline)] px-3 py-3 text-sm text-text-muted">
                    {empty
                        ? `No ${FORMAT_LABELS[matchFormat]} deck yet. Import one, ${mirror ? "play the Mirror, " : ""}or change the Match Format.`
                        : "No deck matches this search."}
                </p>
            )}
        </div>
    );
}
