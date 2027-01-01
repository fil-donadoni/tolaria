// CR 509.1h — "A creature remains blocked even if all the creatures blocking
// it are removed from combat." (issue #13826) The Judge's combat lines name a
// blocked attacker whose only blocker left the battlefield, unambiguously
// among same-named attackers, and never print the engine's tombstone id.
import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { buildVerdictPosition } from "../verdicts/candidates";
import { renderJudgeBoard } from "../verdicts/judgeBoard";
import { seatPlayerId } from "../blade/matcher";

/** Two Grizzly Bears attack; the Llanowar Elves that blocked the second one
 *  has since died (it sits in its owner's graveyard). */
const SPEC: ScenarioSpec = {
    cards: [
        { name: "Grizzly Bears", owner: "me" },
        { name: "Grizzly Bears", owner: "me" },
        { name: "Llanowar Elves", owner: "opp", zone: "graveyard" },
    ],
    turn: 5,
    phase: "DECLARE_BLOCKERS",
    activePlayer: "me",
    combat: {
        attackers: ["Grizzly Bears", { name: "Grizzly Bears", nth: 1 }],
        confirmed: true,
        blockersConfirmed: true,
        departed: {
            blockers: [
                {
                    blocking: [1],
                    now: {
                        zone: "graveyard",
                        name: "Llanowar Elves",
                        seat: "opp",
                    },
                },
            ],
        },
    },
};

describe("the Judge's combat lines (issue #13826, CR 509.1h)", () => {
    it("names the attacker whose blocker left the battlefield as blocked, by its id, and never prints a tombstone", () => {
        const state = buildVerdictPosition(SPEC);
        const seat = seatPlayerId(state, "me");
        const blockedId = state.combat!.attackerIds[1];
        const board = renderJudgeBoard(state, seat);

        expect(board).not.toContain("~left");
        expect(board).toContain(
            `Grizzly Bears [${blockedId}] is blocked (its blocker, Llanowar Elves, left the battlefield)`
        );
        // The other Bears is not called blocked.
        const otherId = state.combat!.attackerIds[0];
        expect(board).not.toContain(`Grizzly Bears [${otherId}] is blocked`);
        // Same-named attackers carry their ids on the attackers line too.
        expect(board).toContain(
            `Combat: attackers Grizzly Bears [${otherId}], Grizzly Bears [${blockedId}]`
        );
    }, 120_000);

    // CR 509.1h: an attacker is neither blocked nor unblocked until blockers
    // are declared, and a reader cannot tell the two moments apart unless the
    // board says so (issue #13714).
    it("says which attackers are unblocked, and only once blockers are declared", () => {
        const build = (blockersConfirmed: boolean) => {
            const state = buildVerdictPosition({
                ...SPEC,
                combat: { ...SPEC.combat!, blockersConfirmed },
            });
            return {
                ids: state.combat!.attackerIds,
                board: renderJudgeBoard(state, seatPlayerId(state, "me")),
            };
        };
        const declared = build(true);
        expect(declared.board).toContain(
            `Grizzly Bears [${declared.ids[0]}] is unblocked`
        );
        expect(declared.board).not.toContain(
            `Grizzly Bears [${declared.ids[1]}] is unblocked`
        );
        expect(build(false).board).not.toContain("is unblocked");
    }, 120_000);
});
