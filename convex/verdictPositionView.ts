// The position a Verdict names, rebuilt and projected for the seat that owed
// the decision (issue #11452, PRD #11330) — what the admin disagreement review
// draws as the real game board, read-only.
//
// Built HERE, not in the browser, because the builder resolves cards by NAME
// against every definition, which the server holds and a browser holds only
// shard by shard. It is the production builder (`buildVerdictPosition`, the
// one `buildVerdictState` and the blade harness call), with the Verdict's
// setup steps replayed: the board the model was asked about, not the spec
// before them. The client receives the same wire shape `game.getPublicState`
// sends, so the board components read it unchanged.
//
// A query on the arguments alone — the Verdict lives in the Verdict Store,
// which only a `"use node"` action reaches, and the review already holds its
// judgement. Nothing is read or written: it is a pure function behind the
// tester gate (admins pass it; the post-game review is open to testers,
// issue #14913).

import { v } from "convex/values";
import { query } from "./_generated/server";
import { assertIsTester } from "./auth";
import { scenarioSpecValidator, type ScenarioSpec } from "./debugScenarioSpec";
import { projectPublicState, type PublicGameState } from "./gameProjections";
import { buildVerdictPosition } from "./gre/ai/verdicts/candidates";
import type { BladeSeat, BladeSetupStep } from "./gre/ai/blade/types";
import { instanceName } from "./gre/describeMove";
import { homonymPermanentIds } from "./gre/ai/verdicts/readerLabel";
import type { GameState } from "./gre/state";

/** The rebuilt position as the deciding seat sees it, or why it could not be
 *  built (a setup step that finds no purchase throws `BladeSetupError`).
 *  `candidateCards[i]` names the cards candidate key `i` picks, in the
 *  built position: a stored description says "resolve choice (1 card)" —
 *  the describer's words, frozen at capture — and which card it was is what
 *  a ruling turns on. */
export type VerdictPositionView =
    | {
          ok: true;
          deciderId: string;
          state: PublicGameState;
          candidateCards: string[][];
          /** The permanents that share their name with another permanent
           *  on the battlefield (`homonymPermanentIds`): the board shows
           *  their id, the one a candidate label names them by (issue
           *  #11967). */
          badgedIds: string[];
      }
    | { ok: false; reason: string };

/** The card instances a candidate's move key picks (a resolution choice's
 *  kept cards, then its second-zone ones marked so), named in `state`; none for a key that names
 *  no card or does not parse. */
export function candidateCardNames(state: GameState, key: string): string[] {
    let move: unknown;
    try {
        move = JSON.parse(key);
    } catch {
        return [];
    }
    if (typeof move !== "object" || move === null) return [];
    const idsOf = (field: string): string[] => {
        const value = (move as Record<string, unknown>)[field];
        return Array.isArray(value)
            ? value.filter((id): id is string => typeof id === "string")
            : [];
    };
    return [
        ...idsOf("cardInstanceIds").map((id) => instanceName(state, id)),
        // An `order-top` answer is a partition (`describeMove`): the binned
        // half is named as such.
        ...idsOf("secondZoneIds").map(
            (id) => `${instanceName(state, id)} (2nd zone)`
        ),
    ];
}

/** No seat: the viewer the position is projected for. Every per-viewer
 *  affordance the projection computes (a hand card's `legalActions`, a
 *  permanent's activatable abilities, an exile cast permission) is keyed on
 *  the viewer's id, so a viewer who is no player gets none of them — the
 *  board drawn from it has nothing to act on. */
export const VERDICT_POSITION_SPECTATOR = "verdict-position-spectator";

/** Build the position (spec + setup steps) and project it as the deciding
 *  seat SAW it — its hand face up, the other seat's hidden — but for a
 *  spectator who acts for nobody: the seat is an information seat (CR 724.4,
 *  the same mechanism that lets a controller see a controlled player's hand),
 *  never the viewer. */
export function verdictPositionView(
    spec: ScenarioSpec,
    setup: BladeSetupStep[] | undefined,
    seat: BladeSeat,
    candidateKeys: readonly string[] = []
): VerdictPositionView {
    try {
        const state = buildVerdictPosition(spec, setup);
        // Mirrors `ScenarioSpec` / `seatPlayerId`: `me` = `players[0]`,
        // `opp` = `players[1]`.
        const deciderId =
            seat === "opp" ? state.players[1].id : state.players[0].id;
        return {
            ok: true,
            deciderId,
            state: projectPublicState(
                state,
                0,
                VERDICT_POSITION_SPECTATOR,
                false,
                [deciderId]
            ),
            candidateCards: candidateKeys.map((key) =>
                candidateCardNames(state, key)
            ),
            badgedIds: [...homonymPermanentIds(state)],
        };
    } catch (cause) {
        return {
            ok: false,
            reason: cause instanceof Error ? cause.message : String(cause),
        };
    }
}

export const positionView = query({
    args: {
        spec: scenarioSpecValidator,
        // Stored as `v.any()` on the outbox row too (`schema.ts`): the step
        // union is engine-shaped and the builder validates it by replaying.
        setup: v.optional(v.any()),
        seat: v.union(v.literal("me"), v.literal("opp")),
        candidateKeys: v.optional(v.array(v.string())),
    },
    handler: async (ctx, args): Promise<VerdictPositionView> => {
        await assertIsTester(ctx);
        return verdictPositionView(
            args.spec as ScenarioSpec,
            args.setup as BladeSetupStep[] | undefined,
            args.seat,
            args.candidateKeys
        );
    },
});
