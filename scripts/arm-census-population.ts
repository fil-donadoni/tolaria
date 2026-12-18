#!/usr/bin/env bun
/**
 * `bun run arm-census:population [--seatings]` — print the Arm Census
 * population (PRD issue #11172) as a table: deck, format, counter count,
 * stratum. `--seatings` adds the first seating's seeded pairing.
 */

import { readSourcedDecks } from "./seed-preset-deck";
import {
    POPULATION_SEED,
    censusPopulation,
    populationTable,
    readCubeLists,
    seatPopulation,
} from "./lib/arm-census-population";

function main(): void {
    const { decks, unread } = readSourcedDecks();
    for (const u of unread) console.error(`unread: ${u}`);
    const population = censusPopulation(decks, readCubeLists());
    console.log(populationTable(population));
    if (process.argv.includes("--seatings")) {
        console.log(`\nseating 1 (seed ${POPULATION_SEED}), A on the play:`);
        for (const s of seatPopulation(population, POPULATION_SEED)) {
            console.log(`  ${s.format}: ${s.a.deck.name} vs ${s.b.deck.name}`);
        }
    }
}

if (import.meta.main) main();
