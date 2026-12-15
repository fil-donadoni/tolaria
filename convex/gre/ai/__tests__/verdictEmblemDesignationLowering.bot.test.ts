// Issue #12477 — a Bot decision on a board where a player owns an emblem or
// holds a designation lowers with it instead of refusing `state-not-captured`:
//
//  - `emblems` — CR 114.2 / 114.4: an emblem in its owner's command zone,
//    lowered into `spec.emblems` by registry key and owner seat;
//  - `monarchId` / `monarchCrownings` — CR 725.1 / 725.3: the monarch's seat
//    and the crown-change count an "until an opponent becomes the monarch"
//    exile measures against (CR 610.3b);
//  - `monarchReturnWatch` — Palace Jailer's watch, its source a zone
//    reference;
//  - `cityBlessingIds` — CR 702.131c: the seats holding the city's blessing.
//
// And the shapes the spec cannot carry refuse by name.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { getEffectivePower } from "../../layers";
import { advancePhase } from "../../phases";
import { hasCityBlessing } from "../../cityBlessing";
import {
    becomeMonarch,
    exileUntilMonarchChanges,
    pushContinuousEffect,
    type CardInstanceState,
    type GameState,
} from "../../state";
import {
    SORIN_LORD_OF_INNISTRAD_EMBLEM_ID,
    TAMIYO_SEASONED_SCHOLAR_EMBLEM_ID,
} from "../../../cards/emblems";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const GIANT = "Hill Giant";
const JAILER = "Palace Jailer";

/** `me`'s turn with priority, a Bolt, a Terror, a Mountain and a Swamp beside
 *  whatever the caller adds, so the decision has more than one candidate. */
function board(
    cards: ScenarioCard[],
    phase: string = "PRECOMBAT_MAIN"
): { state: GameState; botId: string; oppId: string } {
    const state = buildBladeState({
        label: "emblem and player-designation lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Swamp", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Terror", owner: "me", zone: "hand" },
                { name: GIANT, owner: "opp" },
                ...cards,
            ],
            phase,
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return {
        state,
        botId: state.players[0].id,
        oppId: state.players[1].id,
    };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** The lowering the verdict pipeline runs, refusing loudly. */
function lowered(state: GameState, botId: string) {
    const outcome = lowerDecision(
        structuredClone(state),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered;
}

function uncaptured(state: GameState, botId: string): string[] {
    return specFromState(state, { mySeatId: botId }).notCaptured.map(
        (n) => n.field
    );
}

/** The spec through the stored-document normalizer, as a saved scenario is. */
function stored(spec: ScenarioSpec): ScenarioSpec {
    return normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));
}

/** CR 114.2 — an emblem in `ownerId`'s command zone, the instance
 *  `SpellContext.createEmblem` writes (Sorin's display fields: the lowering
 *  reads only the key and the owner). */
function giveEmblem(state: GameState, emblemId: string, ownerId: string) {
    state.nextEmblemSeq = (state.nextEmblemSeq ?? 0) + 1;
    state.emblems = (state.emblems ?? []).concat([
        {
            id: `emblem-${state.nextEmblemSeq}`,
            ownerId,
            emblemId,
            name: "Sorin, Lord of Innistrad emblem",
            text: "Creatures you control get +1/+0.",
            imagePrintId: "327ddaaf-b6a7-4c80-9b38-5ab68181b3d6",
            staticSeq: 900 + state.nextEmblemSeq,
        },
    ]);
}

describe("emblems and player designations lower (issue #12477)", () => {
    it("a planeswalker emblem lowers by key and owner, and its anthem applies on the rebuilt board (CR 114.2 / 114.4)", () => {
        const { state, botId } = board([
            { name: "Grizzly Bears", owner: "me" },
        ]);
        giveEmblem(state, SORIN_LORD_OF_INNISTRAD_EMBLEM_ID, botId);
        const bears = named(state, "Grizzly Bears");
        expect(getEffectivePower(state, bears)).toBe(3);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(spec.emblems).toEqual([
            { owner: "me", emblem: SORIN_LORD_OF_INNISTRAD_EMBLEM_ID },
        ]);
        expect(stored(spec).emblems).toEqual(spec.emblems);
        const rebuilt = buildVerdictPosition(spec);
        const meId = rebuilt.players[0].id;
        expect(
            (rebuilt.emblems ?? []).map(
                ({ id: _id, staticSeq: _seq, ...rest }) => rest
            )
        ).toEqual(
            state.emblems!.map(({ id: _id, staticSeq: _seq, ...rest }) => ({
                ...rest,
                ownerId: meId,
            }))
        );
        expect(rebuilt.emblems![0].staticSeq).toBeGreaterThan(0);
        expect(
            getEffectivePower(rebuilt, named(rebuilt, "Grizzly Bears"))
        ).toBe(3);
        expect(describedMoves(rebuilt, meId)).toEqual(liveMoves);

        // The emblem is what pumps the Bears.
        delete spec.emblems;
        const bare = buildVerdictPosition(spec);
        expect(getEffectivePower(bare, named(bare, "Grizzly Bears"))).toBe(2);
    });

    it("an emblem the opponent owns lowers under the opponent's seat and pumps only its creatures (CR 114.2)", () => {
        const { state, botId, oppId } = board([
            { name: "Grizzly Bears", owner: "me" },
        ]);
        giveEmblem(state, SORIN_LORD_OF_INNISTRAD_EMBLEM_ID, oppId);
        const { spec } = lowered(state, botId);
        expect(spec.emblems).toEqual([
            { owner: "opp", emblem: SORIN_LORD_OF_INNISTRAD_EMBLEM_ID },
        ]);
        const rebuilt = buildVerdictPosition(spec);
        expect(rebuilt.emblems![0].ownerId).toBe(rebuilt.players[1].id);
        expect(getEffectivePower(rebuilt, named(rebuilt, GIANT))).toBe(4);
        expect(
            getEffectivePower(rebuilt, named(rebuilt, "Grizzly Bears"))
        ).toBe(2);
    });

    it("an emblem whose key the registry does not know refuses by name (CR 114.1)", () => {
        const { state, botId } = board([]);
        giveEmblem(state, "no-such-emblem", botId);
        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(spec.emblems).toBeUndefined();
        expect(uncaptured(state, botId)).toContain("emblems");
        expect(dropped.filter((d) => d.startsWith("emblems"))).toHaveLength(1);
    });

    it("the monarch lowers by seat and the rebuilt end step's draw goes to the same seat (CR 725.1 / 725.2)", () => {
        const { state, botId } = board([], "POSTCOMBAT_MAIN");
        becomeMonarch(state, botId);
        expect(state.monarchCrownings).toBe(1);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(spec.monarch).toBe("me");
        expect(spec.monarchCrownings).toBe(1);
        expect(stored(spec).monarch).toBe("me");
        expect(stored(spec).monarchCrownings).toBe(1);
        const rebuilt = buildVerdictPosition(spec);
        const meId = rebuilt.players[0].id;
        expect(rebuilt.monarchId).toBe(meId);
        expect(rebuilt.monarchCrownings).toBe(1);
        expect(describedMoves(rebuilt, meId)).toEqual(liveMoves);

        advancePhase(rebuilt);
        expect(rebuilt.phase).toBe("END_STEP");
        expect(rebuilt.stack).toHaveLength(1);
        expect(rebuilt.stack[0].controllerId).toBe(meId);

        // The designation is what puts the draw on the stack.
        delete spec.monarch;
        const bare = buildVerdictPosition(spec);
        expect(bare.monarchId).toBeUndefined();
        advancePhase(bare);
        expect(bare.stack).toHaveLength(0);
    });

    it("an opponent monarch lowers under the opponent's seat (CR 725.3)", () => {
        const { state, botId, oppId } = board([]);
        becomeMonarch(state, botId);
        becomeMonarch(state, oppId);
        const { spec } = lowered(state, botId);
        expect(spec.monarch).toBe("opp");
        expect(spec.monarchCrownings).toBe(2);
        const rebuilt = buildVerdictPosition(spec);
        expect(rebuilt.monarchId).toBe(rebuilt.players[1].id);
        expect(rebuilt.monarchCrownings).toBe(2);
    });

    it("the crowning card's print pin is inert: a crown from a card lowers without refusing", () => {
        const { state, botId } = board([]);
        becomeMonarch(state, botId, "some-crowning-print");
        expect(state.monarchSourceCardId).toBe("some-crowning-print");
        expect(uncaptured(state, botId)).toEqual([]);
        expect(lowered(state, botId).spec.monarch).toBe("me");
    });

    it("Palace Jailer's watch lowers with its source as a zone reference, and an opponent's crowning on the rebuild returns the exiled creature (CR 725.3 / 610.3)", () => {
        const { state, botId, oppId } = board([{ name: JAILER, owner: "me" }]);
        becomeMonarch(state, botId);
        const jailer = named(state, JAILER);
        exileUntilMonarchChanges(
            state,
            named(state, GIANT).id,
            jailer.id,
            botId,
            state.monarchCrownings ?? 0
        );
        expect(state.players[1].exile).toHaveLength(1);
        void oppId;

        const { spec } = lowered(state, botId);
        expect(spec.monarchReturnWatch).toEqual([
            {
                source: { zone: "battlefield", name: JAILER, seat: "me" },
                controller: "me",
            },
        ]);
        expect(stored(spec).monarchReturnWatch).toEqual(
            spec.monarchReturnWatch
        );
        const rebuilt = buildVerdictPosition(spec);
        const rebuiltJailer = named(rebuilt, JAILER);
        expect(rebuilt.monarchReturnWatch).toEqual([
            { sourceId: rebuiltJailer.id, controllerId: rebuilt.players[0].id },
        ]);
        expect(rebuilt.exileHeld?.[0].sourceId).toBe(rebuiltJailer.id);

        becomeMonarch(rebuilt, rebuilt.players[1].id);
        expect(rebuilt.players[1].exile).toHaveLength(0);
        expect(
            rebuilt.players[1].battlefield.some((c) => cardNameOf(c) === GIANT)
        ).toBe(true);
        expect(rebuilt.monarchReturnWatch).toBeUndefined();
    });

    it("a watch whose source is in no zone the spec can place refuses by name", () => {
        const { state, botId } = board([]);
        state.monarchReturnWatch = [
            { sourceId: "gone-source", controllerId: botId },
        ];
        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(spec.monarchReturnWatch).toBeUndefined();
        expect(uncaptured(state, botId)).toContain("monarchReturnWatch");
        expect(
            dropped.filter((d) => d.startsWith("monarchReturnWatch"))
        ).toHaveLength(1);
    });

    it("the city's blessing lowers per seat (CR 702.131c)", () => {
        const { state, botId, oppId } = board([]);
        state.cityBlessingIds = [oppId];
        const liveMoves = describedMoves(state, botId);
        const { spec } = lowered(state, botId);
        expect(spec.cityBlessing).toEqual({ opp: true });
        expect(stored(spec).cityBlessing).toEqual({ opp: true });
        const rebuilt = buildVerdictPosition(spec);
        expect(hasCityBlessing(rebuilt, rebuilt.players[1].id)).toBe(true);
        expect(hasCityBlessing(rebuilt, rebuilt.players[0].id)).toBe(false);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a rebuild onto a live game holding these facts clears what the spec does not name (CR 114.4 / 725.1 / 702.131b)", () => {
        const { state, botId, oppId } = board([{ name: JAILER, owner: "me" }]);
        giveEmblem(state, SORIN_LORD_OF_INNISTRAD_EMBLEM_ID, botId);
        becomeMonarch(state, oppId, "some-crowning-print");
        state.cityBlessingIds = [botId, oppId];
        state.monarchReturnWatch = [
            { sourceId: named(state, JAILER).id, controllerId: botId },
        ];
        const rebuilt = buildStateFromScenario(
            state,
            { cards: [{ name: "Mountain", owner: "me" }] },
            botId
        );
        expect(rebuilt.emblems).toBeUndefined();
        expect(rebuilt.monarchId).toBeUndefined();
        expect(rebuilt.monarchSourceCardId).toBeUndefined();
        expect(rebuilt.monarchCrownings).toBeUndefined();
        expect(rebuilt.monarchReturnWatch).toBeUndefined();
        expect(rebuilt.cityBlessingIds).toBeUndefined();
    });
    it("an emblem stamped after a lowered continuous effect declares the order the rebuild inverts, unless it only pumps (CR 613.7 / 613.4c)", () => {
        const orderLoss = (emblemId: string) => {
            const { state, botId } = board([
                { name: "Grizzly Bears", owner: "me" },
            ]);
            // A resolved "gains flying until end of turn", stamped BEFORE the
            // emblem (whose stamp is 900 + n).
            const entry = pushContinuousEffect(state, {
                layer: 6,
                affected: {
                    kind: "instances",
                    instanceIds: [named(state, "Grizzly Bears").id],
                },
                expiry: {
                    kind: "duration",
                    duration: { phase: "end-of-turn" },
                    controllerId: botId,
                },
                payload: { kind: "keyword-grant", keyword: "flying" },
                characteristicDefining: false,
            });
            expect(entry.timestamp).toBeLessThan(900);
            giveEmblem(state, emblemId, botId);
            return specFromState(state, { mySeatId: botId }).dropped.filter(
                (d) => d.startsWith("emblems:") && d.includes("BELOW")
            );
        };
        expect(orderLoss(TAMIYO_SEASONED_SCHOLAR_EMBLEM_ID)).toHaveLength(1);
        expect(orderLoss(SORIN_LORD_OF_INNISTRAD_EMBLEM_ID)).toEqual([]);
    });
});
