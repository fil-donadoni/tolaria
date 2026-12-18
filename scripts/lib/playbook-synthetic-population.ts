// The decks Synthetic Verdict games are played with, seated (issue #11346):
// the in-code presets, every fully playable list of the Preset Deck sweep and
// the `[VC]` lists (`playbook-synthetic-decks.ts` says why these). Shared by
// `playbook:synthetic` (the games) and `playbook:deck-fingerprint` (one row
// per deck), so the two read one population. `retiredDecks` seats the lists
// the store still names that the population no longer plays (issue #13360):
// the fingerprint reads them, `playbook:synthetic` never does.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PRESET_DECKS } from "../../convex/deckPresets";
import { poolOracleIds } from "../oracle-compile";
import {
    PRESET_SOURCES,
    resolveListName,
    sourcedDecks,
} from "../seed-preset-deck";
import { parseLockfile } from "./oracle-lockfile";
import {
    RETIRED_DECKS,
    VINTAGE_CUBE_DECKS,
    planOfDeck,
    seatNamedDeck,
    type SeatedDeck,
} from "./playbook-synthetic-decks";
import { isFullyPlayable } from "./tier1-decks";

/** A list name as the Preset Deck sweep resolves it. */
function resolveName(name: string): { id: string; name: string } | null {
    const def = resolveListName(name);
    return def ? { id: def.id, name: def.name } : null;
}

/** The population: every in-code preset, every fully playable list of the
 *  Preset Deck sweep, and the `[VC]` lists. `left` names each deck left out,
 *  as `"<id> (not fully playable)"` or `"<id>: <unresolved names>"`. */
export function syntheticPopulation(root: string): {
    decks: SeatedDeck[];
    left: string[];
} {
    const decks: SeatedDeck[] = PRESET_DECKS.map((p) => ({
        id: p.presetId,
        name: p.name,
        pool: "classic",
        format: p.format,
        plan: planOfDeck(p.presetId),
        cards: p.cards.map((c) => ({ cardId: c.cardId, cardName: c.cardName })),
    }));
    const left: string[] = [];
    const lock = parseLockfile(
        readFileSync(join(root, "data", "oracle-compiled.json"), "utf8")
    );
    const files = PRESET_SOURCES.map((source) => ({
        source,
        file: source.read(root),
    }));
    for (const sourced of sourcedDecks(files, lock, poolOracleIds())) {
        if (sourced.refusal || !isFullyPlayable(sourced.playability)) {
            left.push(`${sourced.deck.slug} (not fully playable)`);
            continue;
        }
        const seated = seatNamedDeck(
            {
                id: sourced.deck.slug,
                name: sourced.deck.name,
                pool: sourced.source.format,
                entries: [...sourced.deck.main],
            },
            sourced.source.format,
            resolveName
        );
        if ("deck" in seated) decks.push(seated.deck);
        else left.push(`${sourced.deck.slug}: ${seated.unresolved.join(", ")}`);
    }
    for (const vc of VINTAGE_CUBE_DECKS) {
        const seated = seatNamedDeck(vc, "freeform", resolveName);
        if ("deck" in seated) decks.push(seated.deck);
        else left.push(`${vc.id}: ${seated.unresolved.join(", ")}`);
    }
    return { decks, left };
}

/** The retired lists (`RETIRED_DECKS`), seated by the population's own name
 *  resolution: fingerprinted, never played. `left` names a list a card of
 *  which no longer resolves, as `"<id>: <unresolved names>"`. */
export function retiredDecks(): { decks: SeatedDeck[]; left: string[] } {
    const decks: SeatedDeck[] = [];
    const left: string[] = [];
    for (const retired of RETIRED_DECKS) {
        const seated = seatNamedDeck(retired, retired.format, resolveName);
        if ("deck" in seated) decks.push(seated.deck);
        else left.push(`${retired.id}: ${seated.unresolved.join(", ")}`);
    }
    return { decks, left };
}
