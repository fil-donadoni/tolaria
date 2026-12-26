#!/usr/bin/env bun
/**
 * 17Lands public game dataset → checked-in Pick Ratings (issue #14752, ADR
 * 0066 amendment). Never a network fetch: download the "game data" file of the
 * set's Premier Draft from https://www.17lands.com/public_datasets (CC BY 4.0)
 * and pass its path. The dataset is not committed; the same file always gives
 * the same output.
 *
 * Usage:
 *   bun scripts/import-pick-ratings.ts <SETCODE> <game_data_public.<SET>.PremierDraft.csv.gz>
 *
 * The set needs a checked-in Booster Config. Its basic lands stay unrated;
 * dataset cards outside the config (Special Guests) are listed and skipped.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { listScopeCards } from "../convex/limited/cardRatingsCore";
import { tryGetDefinition } from "../convex/cards/registry";
import type { PickRatingFile } from "../convex/limited/pickRatings";
import {
    handColumns,
    ratingsFromTallies,
    tallyGame,
    TOP_PLAYER_MIN_GAMES,
    TOP_PLAYER_MIN_WIN_RATE,
    type CardTally,
} from "./lib/seventeen-lands";
import { readTopPlayerRows } from "./lib/seventeen-lands-reader";

const [setArg, datasetPath] = process.argv.slice(2);
if (!setArg || !datasetPath) {
    console.error(
        "usage: bun scripts/import-pick-ratings.ts <SETCODE> <game dataset .csv.gz>"
    );
    process.exit(2);
}
const setCode = setArg.toLowerCase();

const cardIds = new Map<string, string>();
for (const { cardId, name } of listScopeCards(setCode)) {
    if (tryGetDefinition(cardId)?.supertypes?.includes("Basic")) continue;
    cardIds.set(name, cardId);
}
if (cardIds.size === 0) {
    console.error(`${setCode}: no checked-in Booster Config`);
    process.exit(1);
}

const tallies = new Map<string, CardTally>();
const skipped = new Set<string>();
let columns: ReturnType<typeof handColumns> | null = null;
let games = 0;
for await (const { header, row } of readTopPlayerRows(datasetPath)) {
    columns ??= handColumns(header).filter(({ name }) => {
        if (!cardIds.has(name)) skipped.add(name);
        return cardIds.has(name);
    });
    tallyGame(tallies, columns, header, row);
    games++;
}

const ratings = ratingsFromTallies(tallies);
const file: PickRatingFile = {
    setCode,
    source: {
        name: "17Lands public datasets",
        url: "https://www.17lands.com/public_datasets",
        license: "CC BY 4.0",
        method:
            `win rate of the games with the card in hand, ${games} Premier Draft games of players with ` +
            `${TOP_PLAYER_MIN_GAMES}+ games and a ${TOP_PLAYER_MIN_WIN_RATE * 100}%+ win rate, mapped onto the 0-5 scale ` +
            "by scripts/import-pick-ratings.ts",
    },
    ratings: Object.fromEntries(
        [...ratings]
            .map(([name, rating]) => [cardIds.get(name)!, rating] as const)
            .sort(([a], [b]) => (a < b ? -1 : 1))
    ),
};
const out = resolve(
    import.meta.dirname,
    `../data/pick-ratings/${setCode}.json`
);
writeFileSync(out, `${JSON.stringify(file, null, 4)}\n`);

const unrated = [...cardIds.keys()].filter((name) => !ratings.has(name));
console.log(`${out}: ${ratings.size} cards rated from ${games} games`);
console.log(`not in the Booster Config: ${[...skipped].join(", ") || "none"}`);
console.log(
    `in the config, not in the dataset: ${unrated.join(", ") || "none"}`
);
