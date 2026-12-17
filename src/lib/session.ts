import type { Id } from "@convex/_generated/dataModel";
import {
    DEFAULT_DIFFICULTY,
    isOfferedDifficulty,
    type Difficulty,
} from "@convex/gre/difficulty";
import type { FormatId } from "@convex/formatAdmission";

const GAME_KEY = "tolaria:gameId";
const PLAYER_KEY = "tolaria:playerId";
const DECK_KEY = "tolaria:selectedDeckId";
const DIFFICULTY_KEY = "tolaria:aiDifficulty";
const GAMES_FORMAT_KEY = "tolaria:gamesFormat";
// Pre-rename key (issue #5337): read once when the new one is unset.
const LEGACY_GAMES_FORMAT_KEY = "tolaria:matchFormat";
const DECK_FORMAT_FILTER_KEY = "tolaria:deckFormatFilter";
const DECK_ORIGIN_FILTER_KEY = "tolaria:deckOriginFilter";
const PLAY_MODE_KEY = "tolaria:playMode";

/** Best-of-N games format (PRD #387). Bo1 (single Game) or Bo3 (first to two).
 *  Maps to the `bestOf` numeric the Match is created with. */
export type GamesFormat = 1 | 3;
export const DEFAULT_GAMES_FORMAT: GamesFormat = 1;

export function getStoredSession() {
    const gameId = localStorage.getItem(GAME_KEY) as Id<"games"> | null;
    const playerId = localStorage.getItem(PLAYER_KEY);
    return { gameId, playerId };
}

export function storeSession(gameId: Id<"games">, playerId: string) {
    localStorage.setItem(GAME_KEY, gameId);
    localStorage.setItem(PLAYER_KEY, playerId);
}

export function clearSession() {
    localStorage.removeItem(GAME_KEY);
    localStorage.removeItem(PLAYER_KEY);
}

export function getStoredDeckPresetId(): string | null {
    return localStorage.getItem(DECK_KEY);
}

export function storeDeckPresetId(presetId: string) {
    localStorage.setItem(DECK_KEY, presetId);
}

export function clearDeckPresetId() {
    localStorage.removeItem(DECK_KEY);
}

/** vs-AI difficulty (issue #114). Persisted so the next game defaults to the
 *  last choice; falls back to the default preset when unset, stale, or a level
 *  switched off (issue #10113). */
export function getStoredDifficulty(): Difficulty {
    const stored = localStorage.getItem(DIFFICULTY_KEY);
    // Checked against the live offered set, not a hand-maintained union member
    // by member — a hard-coded `"medium" | "hard"` here is exactly how
    // issue #2790's `expert` almost fell back to the default silently despite
    // being a perfectly valid stored value.
    return isOfferedDifficulty(stored) ? stored : DEFAULT_DIFFICULTY;
}

export function storeDifficulty(difficulty: Difficulty) {
    localStorage.setItem(DIFFICULTY_KEY, difficulty);
}

/** Bo1/Bo3 lobby selection (PRD #387). Persisted so the next session defaults
 *  to the last-picked format; falls back to Bo1 when unset or stale. */
export function getStoredGamesFormat(): GamesFormat {
    const stored =
        localStorage.getItem(GAMES_FORMAT_KEY) ??
        localStorage.getItem(LEGACY_GAMES_FORMAT_KEY);
    if (stored === "3") return 3;
    if (stored === "1") return 1;
    return DEFAULT_GAMES_FORMAT;
}

export function storeGamesFormat(format: GamesFormat) {
    localStorage.setItem(GAMES_FORMAT_KEY, String(format));
}

/** The deck shelf's remembered Format (PRD #509, ADR 0036, issues #513 and
 *  #11692): the raw stored string, `null` when unset. Resolved against the
 *  shelf's Formats by `resolveShelfFormat` — a stale value (an old "all", a
 *  retired id) falls back to the first Format there, not here. */
export function getStoredShelfFormat(): string | null {
    return localStorage.getItem(DECK_FORMAT_FILTER_KEY);
}

export function storeShelfFormat(format: FormatId) {
    localStorage.setItem(DECK_FORMAT_FILTER_KEY, format);
}

/** The deck list's second-level Limited Origin filter (issue #2818): `"all"`
 *  or a Limited Origin key. Persisted like the shelf Format above; a stale
 *  key is resolved against the live deck list by the caller. */
export function getStoredDeckOriginFilter(): string {
    return localStorage.getItem(DECK_ORIGIN_FILTER_KEY) ?? "all";
}

export function storeDeckOriginFilter(origin: string) {
    localStorage.setItem(DECK_ORIGIN_FILTER_KEY, origin);
}

/** The lobby's Play-panel game-mode selector (ADR 0101 §10, issue #2591):
 *  **Arena mode** (the GRE enforces the rules — vs Bot, Solo Mode,
 *  multiplayer) or **Cockatrice mode** (a Manual Game — free table, any
 *  printed card). This DRIVES deck filtering and the action set — the
 *  inverse of the pre-#2591 flow, which derived the mode from
 *  `selectedDeck.format === "manual"`. Persisted client-side like the three
 *  sibling lobby toggles above (games format, difficulty, deck-format
 *  filter) rather than in the Convex-backed `userSettings` table: it is a
 *  per-device "what am I about to do" toggle, not a cross-device profile
 *  preference (contrast the density/motion/phase-stop settings in
 *  `useUserPreferences`, which ARE meant to follow the user across
 *  devices) — see the PR for #2591. */
export type PlayMode = "arena" | "cockatrice";
export const DEFAULT_PLAY_MODE: PlayMode = "arena";

export function getStoredPlayMode(): PlayMode {
    const stored = localStorage.getItem(PLAY_MODE_KEY);
    if (stored === "arena" || stored === "cockatrice") return stored;
    return DEFAULT_PLAY_MODE;
}

export function storePlayMode(mode: PlayMode) {
    localStorage.setItem(PLAY_MODE_KEY, mode);
}

const OPENING_ROLL_KEY = "tolaria:openingRollSeen";

/** Whether this browser already threw the opening roll of `matchId` (issue
 *  #11681): a reload during it lands on the result, never on a second throw.
 *  One value, the latest match — a browser plays one match at a time. */
export function openingRollSeen(matchId: string): boolean {
    return localStorage.getItem(OPENING_ROLL_KEY) === matchId;
}

export function markOpeningRollSeen(matchId: string) {
    localStorage.setItem(OPENING_ROLL_KEY, matchId);
}
