// PROTOTYPE — throwaway. Invented accounts for the Users page variants: every
// name, email and number below is fake, generated from a fixed seed. The edge
// cases are on purpose: no email, no avatar, never played, a 32-character
// nickname, four-digit counts, a user not seen for months.
import type { Avatar } from "@convex/lib/avatar";
import { botSeatAvatar } from "@convex/lib/avatar";

export type ProtoOpponentKind = "human" | "bot" | "solo";
export type ProtoResult = "win" | "loss" | "draw" | "none";

export interface ProtoGame {
    id: string;
    finishedAt: number;
    kind: ProtoOpponentKind;
    opponent: string;
    format: string;
    deck: string;
    result: ProtoResult;
    /** "Bo1", or "Bo3 · game 2". */
    match: string;
    turns: number;
    minutes: number;
}

export type ProtoReportState =
    | "not_filed"
    | "open"
    | "closed_completed"
    | "closed_not_planned";

export interface ProtoReport {
    id: string;
    filedAt: number;
    text: string;
    state: ProtoReportState;
    issueNumber: number | null;
    hasSnapshot: boolean;
    hasAttachment: boolean;
}

export interface ProtoEvent {
    id: string;
    name: string;
    kind: "Draft" | "Sealed";
    startedAt: number;
    created: boolean;
    players: string;
    status: "In progress" | "Finished";
    /** Final place, `null` while it runs. */
    place: string | null;
    record: string;
}

export interface ProtoUser {
    id: string;
    nickname: string;
    email: string | null;
    role: "admin" | "tester" | null;
    avatar: Avatar | null;
    joinedAt: number;
    lastSeenAt: number | null;
    lastGameAt: number | null;
    games: number;
    limitedPlayed: number;
    limitedCreated: number;
    customDecks: number;
    limitedDecks: number;
    record: Record<"human" | "bot", { w: number; l: number; d: number }>;
    soloGames: number;
    formats: { format: string; games: number }[];
    recent: ProtoGame[];
    reports: ProtoReport[];
    reportCount: number;
    events: ProtoEvent[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const NOW = Date.now();
/** The day game counting starts: nothing older can be recovered. */
export const COUNTING_SINCE = NOW - 96 * DAY;

// nickname, role, planeswalker art, last seen (h), last game (h), games,
// limited played, limited created, custom decks
type Seed = [
    string,
    ProtoUser["role"],
    string | null,
    number | null,
    number | null,
    number,
    number,
    number,
    number,
];
const SEEDS: Seed[] = [
    ["Marrow", "admin", "Karn", 0.1, 3, 1284, 46, 31, 58],
    ["tundra_wolf", "tester", "Garruk", 2, 2.5, 412, 22, 4, 19],
    ["Ottavia", "tester", "Liliana", 5, 6, 366, 31, 12, 24],
    ["StormCount9", null, "Ral", 9, 9.2, 207, 3, 0, 11],
    ["the_last_keeper_of_the_old_grove", null, "Nissa", 20, 26, 154, 9, 1, 7],
    ["Brine", null, null, 27, 27.5, 98, 14, 2, 5],
    ["mox_ruby", null, "Chandra", 31, 75, 88, 0, 0, 16],
    ["Halloran", "tester", "Gideon", 50, 52, 73, 6, 0, 4],
    ["pilgrim", null, null, 74, 76, 61, 8, 3, 2],
    ["Wren", null, "Elspeth", 98, 99, 45, 5, 0, 6],
    ["dredge_dad", null, "Ashiok", 130, 131, 39, 0, 0, 9],
    ["Ines", null, "Jace", 190, 192, 27, 4, 1, 3],
    ["counterspell", null, null, 260, 300, 22, 1, 0, 2],
    ["Okonkwo", null, "Ajani", 340, 341, 18, 2, 0, 1],
    ["lantern", null, null, 420, 422, 11, 0, 0, 3],
    ["Petra V", null, "Nahiri", 600, 604, 9, 1, 0, 1],
    ["fog_bank", null, null, 790, 800, 4, 0, 0, 1],
    ["Quill", null, "Kaya", 1100, 1101, 2, 0, 0, 0],
    ["newcomer42", null, null, 12, null, 0, 0, 0, 1],
    ["Anselm", null, null, 700, null, 0, 1, 1, 0],
    ["ghost", null, null, null, null, 0, 0, 0, 0],
];

const FORMATS = ["Premodern", "Legacy", "Vintage", "Limited", "Standard"];
const DECKS: Record<string, string[]> = {
    Premodern: ["Goblins", "Landstill", "Enchantress"],
    Legacy: ["Hogaak Tempo", "Lands", "Sneak and Show"],
    Vintage: ["Doomsday", "Prison Shops"],
    Limited: ["Draft — UB fliers", "Sealed — RG"],
    Standard: ["Mono-Red", "Azorius Control"],
};

const REPORTS = [
    "The Bot passes the turn with a lethal attack on the board",
    "Cannot pick a target for the flashback copy, the dialog stays open",
    "Sideboarding closes by itself when I drag the last card back to the main deck, and the countdown starts again from the top",
    "Draft timer keeps running while the pack is loading",
    "Wrong mana symbol on the split card preview",
    "Undo did not give my land back",
    "Card art missing on the phone",
];
const EVENTS: [string, ProtoEvent["kind"]][] = [
    ["Vintage Cube", "Draft"],
    ["Invasion block", "Draft"],
    ["Alpha", "Sealed"],
    ["Urza's Saga", "Sealed"],
];
// Reports filed, by nickname; everyone else filed none.
const REPORT_COUNT: Record<string, number> = {
    Marrow: 37,
    tundra_wolf: 14,
    Ottavia: 21,
    StormCount9: 3,
    Brine: 6,
    Halloran: 9,
    Wren: 1,
    newcomer42: 1,
};

function rng(seed: number): () => number {
    let s = seed * 7919 + 13;
    return () => {
        s = (s * 48271) % 2147483647;
        return s / 2147483647;
    };
}

function buildUser(seed: Seed, index: number): ProtoUser {
    const [nickname, role, art, seen, last, games, lp, lc, decks] = seed;
    const next = rng(index + 1);
    const human = Math.round(games * (0.2 + next() * 0.4));
    const soloGames = Math.round(games * 0.08);
    const bot = games - human - soloGames;
    const split = (n: number) => {
        const d = Math.round(n * 0.02);
        const w = Math.round((n - d) * (0.35 + next() * 0.3));
        return { w, l: n - d - w, d };
    };
    let left = games;
    const formats = FORMATS.map((format, i) => {
        const n =
            i === FORMATS.length - 1
                ? left
                : Math.min(left, Math.round(left * (0.3 + next() * 0.3)));
        left -= n;
        return { format, games: n };
    })
        .filter((row) => row.games > 0)
        .sort((a, b) => b.games - a.games);
    let at = last === null ? 0 : NOW - last * HOUR;
    const recent = Array.from({ length: Math.min(games, 20) }, (_, i) => {
        const roll = next();
        const kind: ProtoOpponentKind =
            roll < 0.38 ? "human" : roll < 0.93 ? "bot" : "solo";
        const format =
            formats[Math.floor(next() * next() * formats.length)].format;
        const others = SEEDS.filter((s) => s[0] !== nickname && s[5] > 20);
        const r = next();
        const game: ProtoGame = {
            id: `${index}-${i}`,
            finishedAt: at,
            kind,
            opponent:
                kind === "human"
                    ? others[Math.floor(next() * others.length)][0]
                    : kind === "bot"
                      ? "Bot"
                      : "Solo",
            format,
            deck: DECKS[format][Math.floor(next() * DECKS[format].length)],
            result:
                kind === "solo"
                    ? "none"
                    : r < 0.48
                      ? "win"
                      : r < 0.97
                        ? "loss"
                        : "draw",
            match: next() < 0.6 ? "Bo1" : `Bo3 · game ${1 + (i % 3)}`,
            turns: 4 + Math.floor(next() * 14),
            minutes: 6 + Math.floor(next() * 38),
        };
        at -= (0.6 + next() * 30) * HOUR;
        return game;
    });
    const reportCount = REPORT_COUNT[nickname] ?? 0;
    const start = NOW - (seen ?? 0) * HOUR;
    const reports = Array.from(
        { length: Math.min(reportCount, 20) },
        (_, i): ProtoReport => {
            const roll = next();
            const state: ProtoReportState =
                i === 1
                    ? "not_filed"
                    : roll < 0.35
                      ? "open"
                      : roll < 0.85
                        ? "closed_completed"
                        : "closed_not_planned";
            return {
                id: `r${index}-${i}`,
                filedAt: start - (i * 3.4 + next() * 3) * DAY,
                text: REPORTS[Math.floor(next() * REPORTS.length)],
                state,
                issueNumber: state === "not_filed" ? null : 15400 - i * 37,
                hasSnapshot: next() < 0.6,
                hasAttachment: next() < 0.3,
            };
        }
    );
    const events = Array.from(
        { length: Math.min(lp, 20) },
        (_, i): ProtoEvent => {
            const [name, kind] = EVENTS[Math.floor(next() * EVENTS.length)];
            const running = i === 0 && (seen ?? 999) < 48;
            const wins = Math.floor(next() * 4);
            return {
                id: `e${index}-${i}`,
                name,
                kind,
                startedAt: start - (i * 4 + next() * 3) * DAY,
                created: i < lc && (i % 2 === 0 || lc > lp / 2),
                players: `${2 + Math.floor(next() * 4)} + ${2 + Math.floor(next() * 3)} Bots`,
                status: running ? "In progress" : "Finished",
                place: running
                    ? null
                    : ["1st", "2nd", "3rd", "4th", "6th"][3 - wins + (i % 2)],
                record: running ? "1–0" : `${wins}–${3 - wins}`,
            };
        }
    );
    return {
        id: `u${index + 1}`,
        nickname,
        email:
            nickname === "ghost"
                ? null
                : `${nickname.toLowerCase().replaceAll(" ", ".")}@example.com`,
        role,
        avatar: art === null ? null : botSeatAvatar(art),
        joinedAt: NOW - (60 + index * 9) * DAY,
        lastSeenAt: seen === null ? null : NOW - seen * HOUR,
        lastGameAt: last === null ? null : NOW - last * HOUR,
        games,
        limitedPlayed: lp,
        limitedCreated: lc,
        customDecks: decks,
        limitedDecks: lp,
        record: { human: split(human), bot: split(bot) },
        soloGames,
        formats,
        recent,
        reports,
        reportCount,
        events,
    };
}

export const PROTO_USERS: ProtoUser[] = SEEDS.map(buildUser);
