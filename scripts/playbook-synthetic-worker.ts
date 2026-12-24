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
//
// `playbook:synthetic paired` (issue #12396) spawns it with
// `PLAYBOOK_PAIRED_ARM` set: each game is then played in that arm
// (`playPairedGame`), the focus deck `PLAYBOOK_PAIRED_FOCUS`; the `with` arm
// answers from the store `PLAYBOOK_PAIRED_STORE` under its calibration
// `PLAYBOOK_PAIRED_CALIBRATION`, or, with `PLAYBOOK_PAIRED_POLICY` (issue
// #13712), under the Playbook Policy in that directory. It writes one `{paired}` line per game and
// one `{position}` line per moved decision that lowered.
//
// `PLAYBOOK_SYNTHETIC_SIDE=exam` (issue #13801) plays exam-side games instead,
// and only those: positions for the owner to rule, never for the Playbook.
import {
    appendFileSync,
    existsSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import {
    playSyntheticGame,
    type SyntheticGameSpec,
} from "../src/lib/ai/selfplay/syntheticPositions";
import {
    PAIRED_PLAYBOOK_VARIANT,
    PAIRED_POLICY_VARIANT,
    playPairedGame,
    type PairedArm,
} from "../src/lib/ai/selfplay/playbookPairedGames";
import { playbookEntriesOfFiles } from "../convex/gre/ai/playbook/entriesFile";
import {
    playbookCalibrationOfText,
    playbookCurveOfStore,
} from "../convex/gre/ai/playbook/calibration";
import {
    DEFAULT_PLAYBOOK_NEIGHBOURS,
    inMemoryPlaybook,
} from "../convex/gre/ai/playbook/inMemory";
import { playbookPolicyOfDir } from "../convex/gre/ai/playbook/policyFiles";
import {
    decisionClassesOfText,
    playbookInClasses,
} from "../convex/gre/ai/playbook/classGate";
import type { Playbook } from "../convex/gre/ai/playbook/consult";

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

/** The store under its Playbook Policy (issue #13712): the Policy proposes,
 *  its pull off the margin curve; refused when the pair was fitted on another
 *  store. */
function pairedPolicy(storePath: string, policyDir: string): Playbook {
    const entries = playbookEntriesOfFiles([
        { name: storePath, text: readFileSync(storePath, "utf8") },
    ]);
    const { policy } = playbookPolicyOfDir(
        { readFileSync, existsSync },
        policyDir,
        entries
    );
    return inMemoryPlaybook(
        entries,
        DEFAULT_PLAYBOOK_NEIGHBOURS,
        undefined,
        policy
    );
}

/** The store the `with` arm reads, refused unless its curve applies: a
 *  Playbook with no curve pulls nothing, and the arm would measure nothing. */
function pairedPlaybook(storePath: string, calibrationPath: string): Playbook {
    const entries = playbookEntriesOfFiles([
        { name: storePath, text: readFileSync(storePath, "utf8") },
    ]);
    const calibration = playbookCalibrationOfText(
        readFileSync(calibrationPath, "utf8"),
        calibrationPath
    );
    if (!playbookCurveOfStore(calibration, entries)) {
        throw new Error(
            `${calibrationPath} was not fitted on ${storePath} (digest or catalogues differ): its proposals would pull nothing`
        );
    }
    return inMemoryPlaybook(entries, calibration.k, calibration);
}

const sampleSide = process.env.PLAYBOOK_SYNTHETIC_SIDE ?? "playbook";
if (sampleSide !== "playbook" && sampleSide !== "exam") {
    console.error(
        `PLAYBOOK_SYNTHETIC_SIDE: ${sampleSide} is not playbook or exam`
    );
    process.exit(2);
}

const arm = process.env.PLAYBOOK_PAIRED_ARM as PairedArm | undefined;
if (arm !== undefined) {
    if (arm !== "with" && arm !== "without") {
        console.error(`PLAYBOOK_PAIRED_ARM: ${arm} is not with or without`);
        process.exit(2);
    }
    const focus = process.env.PLAYBOOK_PAIRED_FOCUS;
    if (!focus) {
        console.error("PLAYBOOK_PAIRED_FOCUS: the focus deck is required");
        process.exit(2);
    }
    const store = process.env.PLAYBOOK_PAIRED_STORE ?? "";
    const policyDir = process.env.PLAYBOOK_PAIRED_POLICY;
    const classes = process.env.PLAYBOOK_PAIRED_CLASSES;
    const whole =
        arm === "without"
            ? null
            : policyDir
              ? pairedPolicy(store, policyDir)
              : pairedPlaybook(
                    store,
                    process.env.PLAYBOOK_PAIRED_CALIBRATION ?? ""
                );
    const playbook =
        whole && classes
            ? playbookInClasses(whole, decisionClassesOfText(classes))
            : whole;
    for (const spec of games) {
        const outcome = playPairedGame(
            spec,
            focus,
            arm,
            playbook,
            policyDir ? PAIRED_POLICY_VARIANT : PAIRED_PLAYBOOK_VARIANT
        );
        const { positions, ...paired } = outcome;
        appendFileSync(
            outPath,
            [
                JSON.stringify({ paired }),
                ...positions.map((position) => JSON.stringify({ position })),
            ].join("\n") + "\n"
        );
        console.log(
            `${outcome.gameId} [${arm}]: ${outcome.reason}, ${outcome.decisions.length} focus decisions, ${positions.length} moved positions`
        );
    }
} else {
    for (const spec of games) {
        const outcome = playSyntheticGame(spec, sampleSide);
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
                    error: outcome.error,
                },
            }),
            ...outcome.positions.map((position) =>
                JSON.stringify({ position })
            ),
        ];
        appendFileSync(outPath, lines.join("\n") + "\n");
        console.log(
            `${outcome.gameId}: ${outcome.reason}${outcome.error ? ` (${outcome.error})` : ""}, ${outcome.positions.length} positions`
        );
    }
}
