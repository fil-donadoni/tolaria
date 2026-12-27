// The funnel measurement over a real capture (ADR 0129 §8): the human seat's
// kept decisions, identified and probed at game end, become class counts —
// and only counts.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "@convex/gre/ai/blade/runner";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import type { GameState } from "@convex/gre/state";
import type { CapturedDecision } from "../human-decision-capture";
import type { TappedMutation } from "../mutation-tap";
import { measureVerdictFunnel, reportVerdictFunnel } from "../verdict-funnel";
import { VERDICT_FUNNEL_LINE } from "@convex/gre/ai/verdicts/funnel";
import {
    VERDICT_FUNNEL_FLAG,
    verdictFunnelEnabled,
} from "../verdict-funnel-flag";

const GAME = "game-3595";

function board(): { state: GameState; human: string } {
    const state = buildBladeState({
        label: "verdict-funnel fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 20,
        },
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, human: state.players[0].id };
}

function handCardId(state: GameState, seat: string, name: string): string {
    const card = state.players
        .find((p) => p.id === seat)!
        .hand.find((c) => c.card.id === getCardByName(name).id);
    if (!card) throw new Error(`fixture: no ${name} in hand`);
    return card.id;
}

const call = (
    name: string,
    seat: string,
    args: Record<string, unknown> = {}
): TappedMutation => ({
    name: `game:${name}`,
    args: { gameId: GAME, playerId: seat, ...args },
});

/** Three decisions: Bolt to the player's own face, a cancelled cast, and a
 *  land drop. */
function game(): CapturedDecision[] {
    const { state, human } = board();
    const bolt = handCardId(state, human, "Lightning Bolt");
    const land = handCardId(state, human, "Mountain");
    const at = (seq: number, calls: TappedMutation[]): CapturedDecision => ({
        source: { state: projectPublicState(state, seq, human), botId: human },
        calls,
    });
    return [
        at(10, [
            call("announceCast", human, { cardInstanceId: bolt }),
            call("selectTarget", human, {
                targetType: "player",
                targetId: human,
            }),
        ]),
        at(11, [
            call("announceCast", human, { cardInstanceId: bolt }),
            call("cancelCast", human),
        ]),
        at(12, [call("playCard", human, { cardInstanceId: land })]),
    ];
}

describe("verdict funnel — measured over the captured decisions", () => {
    it("counts each identified decision by class, and the unidentified apart", async () => {
        const funnel = await measureVerdictFunnel(game(), GAME);
        expect(funnel.label).toBe(GAME);
        expect(funnel.unidentified).toBe(1);
        expect(funnel.unprobed).toBeUndefined();
        expect(funnel.byClass.cast).toEqual({
            decisions: 1,
            distinct: 1,
            disagree: 1,
            aboveMargin: 1,
        });
        expect(funnel.byClass["land-drop"]).toMatchObject({
            decisions: 1,
            distinct: 1,
        });
    });

    it("prints one line of counts — no card, no instance, no position", async () => {
        const lines: string[] = [];
        await reportVerdictFunnel(GAME, game(), (line) => lines.push(line));
        expect(lines).toHaveLength(1);
        const [line] = lines;
        expect(line.startsWith(`${VERDICT_FUNNEL_LINE} `)).toBe(true);
        const parsed = JSON.parse(line.slice(VERDICT_FUNNEL_LINE.length + 1));
        expect(parsed).toEqual(await measureVerdictFunnel(game(), GAME));
        const { state, human } = board();
        expect(line).not.toContain(handCardId(state, human, "Lightning Bolt"));
        expect(line).not.toMatch(/Bolt|Mountain|Bears/);
    });
});

describe("verdict funnel — off unless the tab opted in", () => {
    it('reads only the flag\'s value of "1" as on', () => {
        const storage = (value: string | null) => ({
            getItem: (key: string) =>
                key === VERDICT_FUNNEL_FLAG ? value : null,
        });
        expect(verdictFunnelEnabled(storage(null))).toBe(false);
        expect(verdictFunnelEnabled(storage("0"))).toBe(false);
        expect(verdictFunnelEnabled(storage("1"))).toBe(true);
        expect(
            verdictFunnelEnabled({
                getItem: () => {
                    throw new Error("storage refused");
                },
            })
        ).toBe(false);
    });
});
