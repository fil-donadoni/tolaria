#!/usr/bin/env bun
// `bun run playbook:synthetic sample` — one game's process (issue #11346).
// Never invoked by hand: the script spawns one per game, `--workers` at once,
// so a game that never ends is killed alone, and for the reason
// `scripts/lib/ladder/worker.ts` gives (module-level search state is per
// process).
//
//   bun scripts/playbook-synthetic-worker.ts <games.json> <out.jsonl>
//
// Plays its games one at a time (`playSyntheticGame`) and appends one JSON
// line per game (`{game}`) and per position (`{position}`) the moment the
// game ends, so a run that dies keeps every game it finished.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import {
    playSyntheticGame,
    type SyntheticGameSpec,
} from "../src/lib/ai/selfplay/syntheticPositions";

const [gamesPath, outPath] = process.argv.slice(2);
if (!gamesPath || !outPath) {
    console.error(
        "usage: bun scripts/playbook-synthetic-worker.ts <games.json> <out.jsonl>"
    );
    process.exit(2);
}
const games = JSON.parse(
    readFileSync(gamesPath, "utf8")
) as SyntheticGameSpec[];
writeFileSync(outPath, "");
for (const spec of games) {
    const outcome = playSyntheticGame(spec);
    const lines = [
        JSON.stringify({
            game: {
                gameId: outcome.gameId,
                side: outcome.side,
                decided: outcome.decided,
                reason: outcome.reason,
                decisions: outcome.decisions,
                positions: outcome.positions.length,
                skipped: outcome.skipped,
                byKind: outcome.byKind,
            },
        }),
        ...outcome.positions.map((position) => JSON.stringify({ position })),
    ];
    appendFileSync(outPath, lines.join("\n") + "\n");
    console.log(
        `${outcome.gameId}: ${outcome.reason}, ${outcome.positions.length} positions`
    );
}
