import type { PublicMatch } from "@convex/matches";

/** The running Game score of a Bo3 Match, as the board's context carries it
 *  (issue #13135): absent outside a Bo3. */
export type MatchScore = {
    /** The Game being played, from `currentGameNumber` — never the sum of the
     *  scores, a drawn Game moves nobody's score. */
    gameNumber: number;
    /** Games won, by seat id (`PublicMatchPlayer.id`). */
    scores: Record<string, number>;
};

/** Games a seat must win to take a Bo3. */
export const BO3_GAMES_TO_WIN = 2;

/** The board's Match score from the public Match: only a Bo3 has one. Bo1, a
 *  Game with no Match and Match meta still loading all answer `undefined`. */
export function matchScoreOf(
    match:
        | Pick<PublicMatch, "bestOf" | "currentGameNumber" | "players">
        | null
        | undefined
): MatchScore | undefined {
    if (!match || match.bestOf !== 3) return undefined;
    return {
        gameNumber: match.currentGameNumber,
        scores: Object.fromEntries(match.players.map((p) => [p.id, p.score])),
    };
}

/** The sentence a seat's pips say, e.g. "1 game won, first to 2 (game 2)". */
export function seatMatchScoreSentence(
    score: MatchScore,
    playerId: string
): string {
    const won = Math.min(score.scores[playerId] ?? 0, BO3_GAMES_TO_WIN);
    return `${won} ${won === 1 ? "game" : "games"} won, first to ${BO3_GAMES_TO_WIN} (game ${score.gameNumber})`;
}
