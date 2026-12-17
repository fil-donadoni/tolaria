import type { PublicMatch } from "@convex/matches";

// Play/draw choice UI state for the between-Games interstitial (#394, CR 103.4).
// The previous Game's loser (`match.playDrawChooserId`) chooses play or draw for
// the next Game. This pure helper decides, for a given viewer, whether to show
// the Play/Draw prompt, auto-continue (bot chooser), or wait on the opponent.

/** A seat belongs to the viewer when it equals their handle (2-player) or is one
 *  of their solo seats `${viewerId}-p1` / `${viewerId}-p2`. Mirrors the backend
 *  `matchBelongsToUser` seat test. */
function seatBelongsToViewer(seatId: string, viewerId: string): boolean {
    return seatId === viewerId || seatId.startsWith(`${viewerId}-`);
}

/** The bot seat in a vs-AI Match is `${userId}-p2` (ADR 0000). */
function isBotSeat(seatId: string): boolean {
    return seatId.endsWith("-p2");
}

export type InterstitialChoiceState =
    /** The viewer must pick play or draw before the next Game builds. */
    | { kind: "prompt" }
    /** The bot is the chooser → auto-continue with play, no prompt (#394). */
    | { kind: "auto" }
    /** The opponent (other human) is choosing → the viewer waits. */
    | { kind: "waiting" };

/**
 * Decide the interstitial play/draw UI for `viewerId`, given the Match meta.
 *
 * - In a vs-AI Match where the bot is the chooser → `auto` (server forces play).
 * - When the chooser seat belongs to the viewer (including the solo case, where
 *   the single user controls both seats) → `prompt`.
 * - Otherwise the opponent is choosing → `waiting`.
 *
 * Falls back to `auto` when no chooser is recorded (legacy / first-Game) so the
 * UI never strands the viewer without a way forward.
 */
export function interstitialChoiceState(
    match: Pick<PublicMatch, "playDrawChooserId" | "vsAi" | "solo">,
    viewerId: string
): InterstitialChoiceState {
    const chooserId = match.playDrawChooserId;
    if (chooserId === undefined) return { kind: "auto" };

    if (match.vsAi === true && isBotSeat(chooserId)) return { kind: "auto" };

    // Solo (non-AI): the single user controls both seats and always chooses.
    if (match.solo === true && match.vsAi !== true) return { kind: "prompt" };

    if (seatBelongsToViewer(chooserId, viewerId)) return { kind: "prompt" };

    return { kind: "waiting" };
}

type SeatName = Pick<PublicMatch["players"][number], "id" | "name">;

/** The viewer's own seat; in Solo, where they hold both, the first. */
export function viewerSeatOf<P extends SeatName>(
    match: { players: P[] },
    viewerId: string
): P {
    return (
        match.players.find((p) => p.id === viewerId) ??
        match.players.find((p) => seatBelongsToViewer(p.id, viewerId)) ??
        match.players[0]
    );
}

type ChooserMatch<P extends SeatName = SeatName> = Pick<
    PublicMatch,
    "playDrawChooserId" | "vsAi" | "solo"
> & { players: P[] };

/** Who chooses, as the viewer would say it: `"you"` for their own seat, the
 *  name otherwise — and always the name in Solo, where both seats are theirs. */
function chooserAs(
    match: ChooserMatch,
    viewerId: string
): { you: boolean; name: string } {
    const name =
        match.players.find((p) => p.id === match.playDrawChooserId)?.name ??
        "A player";
    const bothMine = match.solo === true && match.vsAi !== true;
    const you =
        !bothMine && interstitialChoiceState(match, viewerId).kind === "prompt";
    return { you, name };
}

/** The sentence under the opening roll's dice (CR 103.1, issue #11681). */
export function openingRollResult(
    match: ChooserMatch,
    viewerId: string,
    roll: { winner: number; loser: number }
): string {
    const { you, name } = chooserAs(match, viewerId);
    const rolled = `rolled ${roll.winner} against ${roll.loser}`;
    if (you) return `You ${rolled} — your choice`;
    return interstitialChoiceState(match, viewerId).kind === "auto"
        ? `${name} ${rolled} and plays first`
        : `${name} ${rolled} and chooses`;
}

/** Who chooses before game two or three, and why (CR 103.1): the previous
 *  game's loser, or after a draw whoever chose last. `null` without a recorded
 *  chooser. When a match of two games holds one win, which of the two was drawn
 *  is not on the wire; the chooser lost the decided one either way. */
export function nextGameChooserLine(
    match: ChooserMatch<SeatName & { score: number }> & {
        currentGameNumber: number;
    },
    viewerId: string
): string | null {
    if (match.playDrawChooserId === undefined) return null;
    const { you, name } = chooserAs(match, viewerId);
    const won = match.players.reduce((sum, p) => sum + p.score, 0);
    if (won === 0) {
        return `Game ${match.currentGameNumber} was a draw — ${you ? "you choose" : `${name} chooses`} again`;
    }
    const lost =
        won === match.currentGameNumber
            ? `lost game ${match.currentGameNumber}`
            : "lost the last decided game";
    if (you) return `You ${lost} — you choose`;
    return interstitialChoiceState(match, viewerId).kind === "auto"
        ? `${name} ${lost} and plays first`
        : `${name} ${lost} and chooses who plays first`;
}
