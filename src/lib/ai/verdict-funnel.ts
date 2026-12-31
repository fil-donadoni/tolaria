// The Verdict Proposal funnel, measured on a real game (ADR 0129 §8): the
// counts `convex/gre/ai/verdicts/funnel.ts` defines, over the decisions the
// human seat's capture already kept, printed once the game is over.
//
// OFF BY DEFAULT. Only a tab with `localStorage["tolaria.verdictFunnel"]` set
// to "1" measures; the game-end path reads that one key and, when it is
// absent, never loads this module. A game pays nothing during play either
// way: the probe reads the decisions `human-decision-capture.ts` keeps for the
// Verdict Proposal sample, and adds no capture of its own.
//
// COUNTS, NOT RECORDS. The game's result is one console line of class counts
// — no position, no move, no card, nothing sent anywhere, nothing stored. The
// measurer copies the lines of the games they played into
// `bun run verdicts:funnel`, which prints the report's tables.

import { reportHandledError } from "~/lib/diagnostics/handled-errors";
import {
    funnelOfDecision,
    tallyFunnel,
    VERDICT_FUNNEL_LINE,
} from "@convex/gre/ai/verdicts/funnel";
import type {
    DecisionFunnel,
    GameFunnel,
} from "@convex/gre/ai/verdicts/funnel";
import type { CapturedDecision } from "./human-decision-capture";
import { identifyHumanMove } from "./human-move-match";
import { projectedToGameState } from "./state-adapter";

/** Hand the event loop back between decisions: the game-over screen stays
 *  responsive while a long game is probed. */
const yieldToLoop = () => new Promise<void>((r) => setTimeout(r, 0));

/** A game's decisions through the funnel, by Decision Class. */
export async function measureVerdictFunnel(
    decisions: readonly CapturedDecision[],
    label?: string
): Promise<GameFunnel> {
    const counted: DecisionFunnel[] = [];
    let unidentified = 0;
    let unprobed = 0;
    for (const { source, calls } of decisions) {
        const position = projectedToGameState(
            source.state,
            source.knowledge,
            source.botId
        );
        const humanMove = await identifyHumanMove(
            position,
            source.botId,
            calls
        );
        if (!humanMove) {
            unidentified++;
            continue;
        }
        try {
            counted.push(funnelOfDecision(position, source.botId, humanMove));
        } catch (cause: unknown) {
            reportHandledError(cause, "verdict-funnel-probe");
            unprobed++;
        }
        await yieldToLoop();
    }
    return tallyFunnel(counted, unidentified, label, unprobed);
}

/** Measure `gameId`'s decisions and print its one line. Never throws: a
 *  failed measurement costs the game-end path nothing. */
export async function reportVerdictFunnel(
    gameId: string,
    decisions: readonly CapturedDecision[],
    print: (line: string) => void = (line) => console.info(line)
): Promise<void> {
    try {
        const funnel = await measureVerdictFunnel(decisions, gameId);
        print(`${VERDICT_FUNNEL_LINE} ${JSON.stringify(funnel)}`);
    } catch (cause: unknown) {
        console.warn(`${VERDICT_FUNNEL_LINE} measurement failed`, cause);
        reportHandledError(cause, "verdict-funnel");
    }
}
