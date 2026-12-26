/**
 * 17Lands public dataset (https://www.17lands.com/public_datasets, CC BY 4.0)
 * → Pick Ratings and the draft exam: the pure half (issue #14752). The scripts
 * `import-pick-ratings.ts` and `draft-pick-exam.ts` own the I/O.
 *
 * Only the public datasets are a lawful source: the Card Data page's own
 * answer says "This data is only for use on 17Lands.com".
 */
import {
    PICK_RATING_MAX,
    PICK_RATING_MIN,
} from "../../convex/limited/pickRatings";

/** Who counts as a top player: enough games for the win rate to mean
 *  something, and a win rate well above the dataset's 55%. */
export const TOP_PLAYER_MIN_GAMES = 100;
export const TOP_PLAYER_MIN_WIN_RATE = 0.6;

/** Where the ratings sit on the 0-5 scale: LEA's hand ratings have mean 2.87
 *  and standard deviation 1.11, so an average card of a set rates alike. */
export const RATING_CENTRE = 2.9;
export const RATING_PER_DEVIATION = 1;
/** 0 means "never play" on the scale; a win rate cannot say that. */
const RATING_FLOOR = PICK_RATING_MIN + 0.5;

/** Cards with fewer games in hand do not set the mean the others are pulled
 *  towards, nor how strong the pull is. */
const SPREAD_MIN_GAMES = 500;

export interface CardTally {
    games: number;
    wins: number;
}

export function parseCsvLine(line: string): string[] {
    if (!line.includes('"')) return line.split(",");
    const fields: string[] = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
            if (ch !== '"') field += ch;
            else if (line[i + 1] === '"') {
                field += '"';
                i++;
            } else quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") {
            fields.push(field);
            field = "";
        } else field += ch;
    }
    fields.push(field);
    return fields;
}

/** Reads the last two columns (`user_n_games_bucket`,
 *  `user_game_win_rate_bucket`) without parsing the row: nine rows in ten are
 *  dropped here, and a row has over a thousand columns. */
export function isTopPlayerRow(line: string): boolean {
    const last = line.lastIndexOf(",");
    const previous = line.lastIndexOf(",", last - 1);
    const winRate = line.slice(last + 1);
    const games = line.slice(previous + 1, last);
    if (winRate === "" || games === "") return false;
    return (
        Number(games) >= TOP_PLAYER_MIN_GAMES &&
        // The bucket is a float: 0.6 may be written 0.6000000000000001.
        Number(winRate) >= TOP_PLAYER_MIN_WIN_RATE - 1e-6
    );
}

/** Throws unless the last two columns are the ones `isTopPlayerRow` reads. */
export function assertPlayerColumns(header: readonly string[]): void {
    const tail = header.slice(-2).join(",");
    if (tail !== "user_n_games_bucket,user_game_win_rate_bucket")
        throw new Error(
            `17Lands dataset: the last two columns are "${tail}", not the player buckets`
        );
}

export interface HandColumn {
    name: string;
    openingHand: number;
    drawn: number;
}

export function handColumns(header: readonly string[]): HandColumn[] {
    const index = new Map(header.map((column, i) => [column, i]));
    return header
        .filter((column) => column.startsWith("deck_"))
        .map((column) => {
            const name = column.slice("deck_".length);
            return {
                name,
                openingHand: index.get(`opening_hand_${name}`)!,
                drawn: index.get(`drawn_${name}`)!,
            };
        });
}

/** Card name → Card ID of the cards an import rates: a scope's cards without
 *  its basic lands, which every deck gets for free. */
export function ratableCards(
    cards: readonly { cardId: string; name: string }[],
    isBasicLand: (cardId: string) => boolean
): Map<string, string> {
    return new Map(
        cards
            .filter(({ cardId }) => !isBasicLand(cardId))
            .map(({ cardId, name }) => [name, cardId])
    );
}

/** Splits the dataset's cards into those we rate and the names we do not:
 *  basic lands and cards on no sheet of the Booster Config. */
export function splitColumns(
    columns: readonly HandColumn[],
    ratable: ReadonlyMap<string, string>
): { rated: HandColumn[]; skipped: string[] } {
    return {
        rated: columns.filter(({ name }) => ratable.has(name)),
        skipped: columns
            .map(({ name }) => name)
            .filter((name) => !ratable.has(name)),
    };
}

/** Adds one game: a card counts once per copy that reached the hand. */
export function tallyGame(
    tallies: Map<string, CardTally>,
    columns: readonly HandColumn[],
    header: readonly string[],
    row: readonly string[]
): void {
    const won = row[header.indexOf("won")] === "True";
    for (const { name, openingHand, drawn } of columns) {
        const copies = Number(row[openingHand]) + Number(row[drawn]);
        if (copies === 0) continue;
        const tally = tallies.get(name) ?? { games: 0, wins: 0 };
        tally.games += copies;
        if (won) tally.wins += copies;
        tallies.set(name, tally);
    }
}

function mean(values: readonly number[]): number {
    return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function variance(values: readonly number[]): number {
    const m = mean(values);
    return mean(values.map((v) => (v - m) ** 2));
}

/**
 * Win rate in hand → 0-5 rating. A card's rate is first pulled towards the
 * set's mean by as many average games as its own luck is worth (empirical
 * Bayes: binomial noise against the real spread between cards), then placed
 * linearly around `RATING_CENTRE`. One decimal.
 */
export function ratingsFromTallies(
    tallies: ReadonlyMap<string, CardTally>
): Map<string, number> {
    const seen = [...tallies].filter(([, t]) => t.games > 0);
    const rate = (t: CardTally) => t.wins / t.games;
    const solid = seen
        .map(([, t]) => t)
        .filter((t) => t.games >= SPREAD_MIN_GAMES);
    if (solid.length < 2)
        throw new Error(
            `ratingsFromTallies: ${solid.length} cards with ${SPREAD_MIN_GAMES}+ games in hand, at least 2 needed`
        );
    const centre = mean(solid.map(rate));
    const luck = centre * (1 - centre);
    const spread =
        variance(solid.map(rate)) - mean(solid.map((t) => luck / t.games));
    // No spread beyond luck: every card is the average card.
    if (spread <= 0)
        return new Map(seen.map(([name]) => [name, RATING_CENTRE]));

    const pull = luck / spread;
    const pulled = seen.map(
        ([name, t]) =>
            [name, (t.wins + pull * centre) / (t.games + pull)] as const
    );
    const rates = pulled.map(([, r]) => r);
    const middle = mean(rates);
    const deviation = Math.sqrt(variance(rates));
    return new Map(
        pulled.map(([name, r]) => {
            const raw =
                RATING_CENTRE +
                (RATING_PER_DEVIATION * (r - middle)) / deviation;
            const bounded = Math.min(
                PICK_RATING_MAX,
                Math.max(RATING_FLOOR, raw)
            );
            return [name, Math.round(bounded * 10) / 10];
        })
    );
}
