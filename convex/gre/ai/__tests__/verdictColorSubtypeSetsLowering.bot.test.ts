// Issue #12830 — a Bot decision on a board holding one of the colour, subtype
// or supertype overlays a continuous effect left lowers with it instead of
// refusing `state-not-captured`:
//
//  - the layer-5 colour ledger — CR 105.3 / 613.1e: `colorOverride`,
//    `colorOverrideSeq`, `temporaryColorOverrides` (a resolved `setColor`),
//    lowered into `overlays.colorSets` in CR 613.7 timestamp order;
//  - the subtype SETS — CR 205.1a / 305.7: `indefiniteSubtypeSet` and
//    `temporarySubtypeChange`, lowered into `overlays.subtypeSets`;
//  - a stored registry entry's supertype or colour change — CR 611.3b: a
//    lingering static's snapshot, lowered into `spec.continuousEffects`, and
//    with it the layer 4-5 derived output (`grantedSupertypes`, `colorSet`);
//  - `worldSeq` — CR 704.5k: the world rule's stamp, minted afresh.
//
// And the shapes the spec cannot carry refuse by name.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { specFromState } from "../../scenarioBuilder";
import { syncLayers2to5 } from "../../layers2to5";
import {
    allocStaticTimestamp,
    applyColorOverrideToPermanent,
    applyIndefiniteSubtypeSet,
    pushContinuousEffect,
    type CardInstanceState,
    type GameState,
} from "../../state";
import type { ContinuousEffectInlinePayload } from "../../continuousEffects";
import type { Color } from "../../../cards/types";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
} from "../../../debugScenarioSpec";

const GIANT = "Hill Giant";

/** `me`'s precombat main, with a Bolt, a Terror, a Mountain and a Swamp beside whatever
 *  the caller adds, so the decision has more than one candidate and a
 *  colour-gated one. */
function board(cards: ScenarioCard[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "colour and subtype sets lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Swamp", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Terror", owner: "me", zone: "hand" },
                { name: GIANT, owner: "opp" },
                ...cards,
            ],
            phase: "PRECOMBAT_MAIN",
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
    return { state, botId: state.players[0].id };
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

/** CR 611.3b — what a lingering static's snapshot pushes as its source
 *  departs (`snapshotLingeringStaticEffects`): an `instances` entry with a
 *  stated duration. */
function linger(
    state: GameState,
    card: CardInstanceState,
    layer: 4 | 5,
    payload: ContinuousEffectInlinePayload
): void {
    pushContinuousEffect(state, {
        layer,
        affected: { kind: "instances", instanceIds: [card.id] },
        expiry: {
            kind: "duration",
            duration: { phase: "end-of-turn" },
            controllerId: state.players[0].id,
        },
        payload,
        characteristicDefining: false,
    });
    syncLayers2to5(state);
}

/** CR 105.3 — what `SpellContext.setColorOverride` writes. */
function setColor(
    state: GameState,
    card: CardInstanceState,
    colors: Color[],
    untilEndOfTurn: boolean
): void {
    applyColorOverrideToPermanent(
        card,
        colors,
        untilEndOfTurn ? { phase: "end-of-turn" } : undefined,
        allocStaticTimestamp(state)
    );
    syncLayers2to5(state);
}

describe("colour, subtype and supertype sets lower (issue #12830)", () => {
    it("a creature a resolved effect turned black lowers its colour ledger, and the rebuild still refuses the Terror at it (CR 105.3 / 613.1e)", () => {
        const { state, botId } = board([]);
        setColor(state, named(state, GIANT), ["B"], false);
        const liveMoves = describedMoves(state, botId);
        expect(liveMoves.some((m) => m.includes("Terror"))).toBe(false);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT);
        expect(entry?.overlays).toEqual({ colorSets: [{ colors: ["B"] }] });
        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, GIANT).colorOverride).toEqual(["B"]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The set is what bars the target: without it the rebuild offers the
        // Terror at a red Giant.
        delete entry!.overlays;
        const bare = buildVerdictPosition(spec);
        expect(describedMoves(bare, bare.players[0].id)).not.toEqual(liveMoves);
    });

    it("a timed colour set over an indefinite one lowers both rows in timestamp order, each with its own end (CR 611.2a / 613.7)", () => {
        const { state, botId } = board([]);
        const giant = named(state, GIANT);
        setColor(state, giant, ["G"], false);
        setColor(state, giant, ["B"], true);
        expect(giant.temporaryColorOverrides?.length).toBe(2);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(spec.cards.find((c) => c.name === GIANT)?.overlays).toEqual({
            colorSets: [
                { colors: ["G"] },
                { colors: ["B"], duration: { phase: "end-of-turn" } },
            ],
        });
        const rebuiltGiant = named(buildVerdictPosition(spec), GIANT);
        const rows = rebuiltGiant.temporaryColorOverrides ?? [];
        expect(rows.map((r) => [r.colors, r.duration])).toEqual([
            [["G"], undefined],
            [["B"], { phase: "end-of-turn" }],
        ]);
        expect(rows[0].seq!).toBeLessThan(rows[1].seq!);
        expect(rebuiltGiant.colorOverride).toEqual(["B"]);
        expect(rebuiltGiant.colorOverrideSeq).toBe(rows[1].seq);
        const rebuilt = buildVerdictPosition(spec);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a land whose subtypes a resolved effect set lowers the set, and taps for the new colour on the rebuild (CR 205.1a / 305.7)", () => {
        const { state, botId } = board([
            { name: "Ancestral Recall", owner: "me", zone: "hand" },
        ]);
        const swamp = named(state, "Swamp");
        applyIndefiniteSubtypeSet(
            swamp,
            ["Island"],
            allocStaticTimestamp(state)
        );
        syncLayers2to5(state);
        expect(swamp.subtypes).toEqual(["Island"]);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find(
            (c) => c.name === "Swamp" && c.overlays !== undefined
        );
        expect(entry?.overlays).toEqual({
            subtypeSets: [{ subtypes: ["Island"], restoreSubtypes: ["Swamp"] }],
        });
        const rebuilt = buildVerdictPosition(spec);
        const sets = rebuilt.players[0].battlefield
            .map((c) => c.indefiniteSubtypeSet)
            .filter((s) => s !== undefined);
        expect(sets.map((s) => [s.subtypes, s.restoreSubtypes])).toEqual([
            [["Island"], ["Swamp"]],
        ]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        delete entry!.overlays;
        const bare = buildVerdictPosition(spec);
        expect(describedMoves(bare, bare.players[0].id)).not.toEqual(liveMoves);
    });

    it("a timed subtype set resolved after an indefinite one lowers both in timestamp order, and the later one still shows (CR 613.7)", () => {
        const { state, botId } = board([]);
        const swamp = named(state, "Swamp");
        applyIndefiniteSubtypeSet(
            swamp,
            ["Forest"],
            allocStaticTimestamp(state)
        );
        swamp.temporarySubtypeChange = {
            subtypes: ["Island"],
            restoreSubtypes: ["Swamp"],
            duration: { phase: "untap", playerId: botId },
            seq: allocStaticTimestamp(state),
        };
        syncLayers2to5(state);
        expect(swamp.subtypes).toEqual(["Island"]);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(
            spec.cards.find((c) => c.overlays?.subtypeSets)?.overlays
        ).toEqual({
            subtypeSets: [
                { subtypes: ["Forest"], restoreSubtypes: ["Swamp"] },
                {
                    subtypes: ["Island"],
                    restoreSubtypes: ["Swamp"],
                    duration: { phase: "untap", player: "me" },
                },
            ],
        });
        const rebuilt = buildVerdictPosition(spec);
        const changed = rebuilt.players[0].battlefield.find(
            (c) => c.temporarySubtypeChange
        )!;
        expect(changed.subtypes).toEqual(["Island"]);
        expect(changed.temporarySubtypeChange?.duration).toEqual({
            phase: "untap",
            playerId: rebuilt.players[0].id,
        });
        expect(changed.indefiniteSubtypeSet!.seq!).toBeLessThan(
            changed.temporarySubtypeChange!.seq!
        );
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a lingering supertype change lowers as its registry entry, and the derived supertypes come back (CR 611.3b / 205.4a)", () => {
        const { state, botId } = board([]);
        const giant = named(state, GIANT);
        linger(state, giant, 4, { kind: "supertype-change", add: ["Snow"] });
        expect(giant.grantedSupertypes?.map((g) => g.supertype)).toEqual([
            "Snow",
        ]);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(spec.continuousEffects).toEqual([
            {
                layer: 4,
                affected: { opp: [GIANT] },
                controller: "me",
                duration: { phase: "end-of-turn" },
                payload: { kind: "supertype-change", add: ["Snow"] },
            },
        ]);
        const rebuilt = buildVerdictPosition(spec);
        expect(
            named(rebuilt, GIANT).grantedSupertypes?.map((g) => g.supertype)
        ).toEqual(["Snow"]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a lingering colour set lowers as its registry entry, and the rebuild still refuses the Terror (CR 611.3b / 105.3)", () => {
        const { state, botId } = board([]);
        linger(state, named(state, GIANT), 5, {
            kind: "color-change",
            set: ["B"],
        });
        const liveMoves = describedMoves(state, botId);
        expect(liveMoves.some((m) => m.includes("Terror"))).toBe(false);

        const { spec } = lowered(state, botId);
        expect(spec.continuousEffects?.map((e) => e.payload)).toEqual([
            { kind: "color-change", set: ["B"] },
        ]);
        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, GIANT).colorSet?.colors).toEqual(["B"]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a world permanent is stamped afresh on the rebuild (CR 704.5k)", () => {
        const { state, botId } = board([{ name: "Arboria", owner: "me" }]);
        const { spec } = lowered(state, botId);
        expect(uncaptured(state, botId)).not.toContain("worldSeq");
        expect(
            named(buildVerdictPosition(spec), "Arboria").worldSeq
        ).toBeDefined();
    });

    it("derived colours whose ledger cannot come back refuse by name", () => {
        const { state, botId } = board([]);
        const giant = named(state, GIANT);
        // An unstamped override with no copy to restate it.
        giant.colorOverride = ["B"];
        syncLayers2to5(state);
        expect(giant.colorSet?.colors).toEqual(["B"]);
        const fields = uncaptured(state, botId);
        expect(fields).toContain("colorOverride");
        expect(fields).toContain("colorSet");
    });

    it("a subtype set with no layer timestamp refuses by name (CR 613.7)", () => {
        const { state, botId } = board([]);
        named(state, "Swamp").indefiniteSubtypeSet = {
            restoreSubtypes: ["Swamp"],
            subtypes: ["Island"],
        };
        expect(uncaptured(state, botId)).toContain("indefiniteSubtypeSet");
    });

    it("a stored block keeps well-formed sets and drops a malformed ledger whole (ADR 0044 tolerant load)", () => {
        const stored = {
            cards: [
                {
                    name: GIANT,
                    owner: "opp",
                    overlays: {
                        colorSets: [
                            { colors: ["G"] },
                            {
                                colors: [],
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                        subtypeSets: [
                            { subtypes: ["Forest"], restoreSubtypes: [] },
                            {
                                subtypes: ["Giant"],
                                restoreSubtypes: ["Giant"],
                                duration: { phase: "untap", player: "opp" },
                                family: "creature",
                            },
                        ],
                    },
                },
                {
                    name: "Grizzly Bears",
                    owner: "opp",
                    overlays: {
                        // A second indefinite row above a timed one, and two
                        // indefinite subtype sets: no live ledger holds either.
                        colorSets: [
                            { colors: ["G"], duration: { phase: "upkeep" } },
                            { colors: ["U"] },
                        ],
                        subtypeSets: [
                            { subtypes: ["Bear"], restoreSubtypes: [] },
                            { subtypes: ["Elf"], restoreSubtypes: [] },
                        ],
                        monstrous: true,
                    },
                },
            ],
            continuousEffects: [
                {
                    layer: 5,
                    affected: { opp: [GIANT] },
                    controller: "me",
                    payload: { kind: "color-change", set: ["B"] },
                },
                {
                    layer: 4,
                    affected: { opp: [GIANT] },
                    controller: "me",
                    payload: { kind: "color-change", set: ["B"] },
                },
            ],
        };
        const normalized = normalizeScenarioSpec(stored);
        const [kept, partial] = normalized.cards;
        expect(kept.overlays).toEqual(stored.cards[0].overlays);
        expect(partial.overlays).toEqual({ monstrous: true });
        // A colour change in layer 4 is no entry at all.
        expect(normalized.continuousEffects).toEqual([
            stored.continuousEffects[0],
        ]);
    });
});
