// The profile avatar (PRD #11670, issue #11678): the art of ONE card print
// plus a crop inside the circle. Stored as a reference — no upload, no new
// storage — so the only thing the server owes is that the reference is a
// real-looking print id and the crop is in range. Pure, so the mutation and
// the client picker share one definition of "valid".

import { v } from "convex/values";
import { planeswalkerPrintId } from "../limited/planeswalkerNames";

export const AVATAR_ZOOM_MIN = 1;
export const AVATAR_ZOOM_MAX = 4;

/** A Scryfall print UUID, dashed, lowercase (ADR 0080). Synthetic ids
 *  (`token:…`, `${printId}#kind`) can never match: they are not Scryfall ids
 *  and never reach a Scryfall URL. */
const PRINT_ID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The stored shape on `users.avatar`. `x`/`y` are the point of the art (0–1
 *  across/down) shown at the circle's centre; `zoom` scales from the
 *  fit-the-short-side base. */
export type Avatar = {
    printId: string;
    x: number;
    y: number;
    zoom: number;
};

export const avatarValidator = v.object({
    printId: v.string(),
    x: v.number(),
    y: v.number(),
    zoom: v.number(),
});

function inRange(n: number, min: number, max: number): boolean {
    return Number.isFinite(n) && n >= min && n <= max;
}

/** Validates an avatar write and returns its canonical form. Throws on a
 *  print id that is not a Scryfall UUID or a crop outside its range. */
export function normalizeAvatar(input: Avatar): Avatar {
    const printId = input.printId.trim().toLowerCase();
    if (!PRINT_ID_RE.test(printId)) throw new Error("Invalid avatar print id");
    if (
        !inRange(input.x, 0, 1) ||
        !inRange(input.y, 0, 1) ||
        !inRange(input.zoom, AVATAR_ZOOM_MIN, AVATAR_ZOOM_MAX)
    ) {
        throw new Error("Invalid avatar crop");
    }
    return { printId, x: input.x, y: input.y, zoom: input.zoom };
}

/** The owning user id of a seat handle: `players[].id` is the user id itself
 *  (2-player) or `${userId}-p1` / `${userId}-p2` (solo; CLAUDE.md § Player
 *  identity in games). Convex ids contain no `-`. */
export function seatUserId(seatId: string): string {
    return seatId.replace(/-p[12]$/, "");
}

/** The seats whose avatar a board asks for. The Bot's seat of a vs-AI game is
 *  `${userId}-p2` — the human's own id plus a suffix — so asking for it would
 *  paint the human's art on the Bot; it is dropped (the Bot has no profile). */
export function avatarSeatIds(
    seatIds: readonly string[],
    vsAi: boolean
): string[] {
    return seatIds.filter((id) => !(vsAi && id.endsWith("-p2")));
}

/** The Bot's avatar (issue #11679): the art of the planeswalker it is named
 *  after, framed on the upper-middle of the art. `null` for a name that is no
 *  planeswalker (a "Bot 3" fallback) — the seat then shows its initial. */
export function botSeatAvatar(name: string): Avatar | null {
    const printId = planeswalkerPrintId(name);
    return printId === null ? null : { printId, x: 0.5, y: 0.4, zoom: 1 };
}
