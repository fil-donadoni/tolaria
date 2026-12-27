// Issue #12471 — a Bot decision on a board holding a continuous-effect overlay
// a resolved effect left on a permanent lowers with it instead of refusing
// `state-not-captured`. CR 205.1b / 613.1d: a subtype added "in addition to
// its other types" (amass's "It becomes an Orc", Guide of Souls' Angel) is a
// layer-4 effect the rebuild, which places the permanent rather than resolving
// the effect, never applies again. Three designations the rebuild never
// re-earns: monstrous from Monstrosity (CR 701.37b), saddled from Saddle
// (CR 702.171b), and a Class level (CR 717.2b). CR 613.1d /
// 613.1e: a supertype or colour a board source's static ability gives a
// permanent is derived output the rebuild re-derives from that source.
// CR 613.7d: a graveyard-functioning static's timestamp is re-minted as the
// rebuild places the graveyard.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { deriveRightHalfPosition } from "../verdicts/pairDerivation";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { getEffectivePower, getEffectiveToughness } from "../../layers";
import { getEffectiveColors } from "../../../cards/effectiveColors";
import { syncLayers2to5 } from "../../layers2to5";
import {
    allocStaticTimestamp,
    type CardInstanceState,
    type GameState,
} from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioCardOverlays,
} from "../../../debugScenarioSpec";

const BEARS = "Grizzly Bears";
const GIANT = "Hill Giant";
const LORD = "Lord of Atlantis";
const SERUM = "Super-Soldier Serum";

/** `me`'s precombat main, with a Bolt and a Mountain beside whatever the
 *  caller adds, so the decision has more than one candidate. */
function board(cards: ScenarioCard[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "overlays lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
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
        const found = [
            ...player.battlefield,
            ...player.graveyard,
            ...player.exile,
        ].find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

function lowered(state: GameState, botId: string, raw = false) {
    const outcome = lowerDecision(
        raw
            ? structuredClone(state)
            : withoutUncapturedState(structuredClone(state)),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered;
}

/** CR 205.1b — what `SpellContext.addSubtype` writes: one ledger row per
 *  added subtype, stamped, then the layer-4 derivation. */
function addSubtype(
    state: GameState,
    card: CardInstanceState,
    subtype: string
): void {
    card.subtypeAddHolds = (card.subtypeAddHolds ?? []).concat([
        { subtype, seq: allocStaticTimestamp(state) },
    ]);
    syncLayers2to5(state);
}

/** The characteristics the layer system computes, side by side. */
function characteristics(state: GameState, card: CardInstanceState) {
    return {
        power: getEffectivePower(state, card),
        toughness: getEffectiveToughness(state, card),
        types: card.types.slice().sort(),
        subtypes: card.subtypes.slice().sort(),
        colors: getEffectiveColors(card).slice().sort(),
    };
}

describe("continuous-effect overlays on an object lower (issue #12471)", () => {
    it("a creature that became a Merfolk in addition to its other types lowers instead of refusing, and Lord of Atlantis pumps it the same on the rebuild (CR 205.1b / 613.1d)", () => {
        const { state, botId } = board([
            { name: BEARS, owner: "me" },
            { name: LORD, owner: "me" },
        ]);
        addSubtype(state, named(state, BEARS), "Merfolk");
        const live = characteristics(state, named(state, BEARS));
        expect(live.subtypes).toContain("Merfolk");
        expect(live.power).toBe(3);
        const liveMoves = describedMoves(state, botId);

        const { spec, dropped } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === BEARS);
        expect(entry?.overlays).toEqual({ subtypeAdds: ["Merfolk"] });
        // The lowered add is part of the drift baseline, not a drift.
        expect(dropped.some((d) => d.startsWith(`${BEARS} (me)`))).toBe(false);

        const rebuilt = buildVerdictPosition(spec);
        const bears = named(rebuilt, BEARS);
        expect(bears.subtypeAddHolds?.map((h) => h.subtype)).toEqual([
            "Merfolk",
        ]);
        expect(characteristics(rebuilt, bears)).toEqual(live);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The add is what the Lord reads: without it the rebuild is a 2/2.
        delete entry!.overlays;
        const bare = buildVerdictPosition(spec);
        expect(getEffectivePower(bare, named(bare, BEARS))).toBe(2);
    });

    it("two adds keep their timestamp order, and a token keeps its adds through the token placement path (CR 613.7)", () => {
        const { state, botId } = board([]);
        const giant = named(state, GIANT);
        addSubtype(state, giant, "Orc");
        addSubtype(state, giant, "Angel");
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.cards.find((c) => c.name === GIANT)?.overlays).toEqual({
            subtypeAdds: ["Orc", "Angel"],
        });
        spec.cards.push({
            name: "Wasp",
            owner: "me",
            token: true,
            overlays: { subtypeAdds: ["Orc"] },
        });
        const rebuilt = buildStateFromScenario(state, spec);
        const holds = named(rebuilt, GIANT).subtypeAddHolds ?? [];
        expect(holds.map((h) => h.subtype)).toEqual(["Orc", "Angel"]);
        expect(holds[0].seq).toBeLessThan(holds[1].seq);
        const wasp = rebuilt.players[0].battlefield.find((c) => c.isToken);
        expect(wasp?.subtypes).toContain("Orc");
    });

    it("an animated manland lowers instead of refusing, with the same types, colours and power/toughness on the rebuild and no drift line (CR 611.1 / 613.1d)", () => {
        const manlands: [string, NonNullable<ScenarioCard["animated"]>][] = [
            [
                "Inkmoth Nexus",
                {
                    power: 1,
                    toughness: 1,
                    subtypes: ["Phyrexian", "Blinkmoth"],
                    additionalTypes: ["Artifact"],
                    duration: { phase: "end-of-turn" },
                },
            ],
            [
                "Mutavault",
                {
                    power: 2,
                    toughness: 2,
                    allCreatureTypes: true,
                    duration: { phase: "end-of-turn" },
                },
            ],
        ];
        for (const [land, animated] of manlands) {
            const { state, botId } = board([
                { name: land, owner: "me", animated },
            ]);
            const live = characteristics(state, named(state, land));
            expect(live.types).toContain("Creature");
            const liveMoves = describedMoves(state, botId);

            // Raw: the helper strips every key outside the GLOBAL allowlist,
            // and `animation` is rebuild behaviour per card.
            const { spec, dropped } = lowered(state, botId, true);
            expect(
                dropped.filter((d) => d.includes("differ from the printed"))
            ).toEqual([]);
            const rebuilt = buildVerdictPosition(spec);
            expect(characteristics(rebuilt, named(rebuilt, land))).toEqual(
                live
            );
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                liveMoves
            );
        }
    });

    const DESIGNATIONS: [
        keyof CardInstanceState & keyof ScenarioCardOverlays,
        true | number,
    ][] = [
        ["monstrous", true],
        ["saddled", true],
        ["solved", true],
        ["classLevel", 2],
    ];

    it.each(DESIGNATIONS)(
        "`%s` survives specFromState → buildStateFromScenario, candidates unchanged",
        (field, value) => {
            const { state, botId } = board([]);
            (named(state, GIANT) as Record<string, unknown>)[field] = value;
            const live = describedMoves(state, botId);

            const { spec, notCaptured } = specFromState(state, {
                mySeatId: botId,
            });
            expect(notCaptured.map((n) => n.field)).not.toContain(field);
            const entry = spec.cards.find((c) => c.name === GIANT);
            expect(entry?.overlays?.[field]).toEqual(value);

            const rebuilt = buildStateFromScenario(state, spec);
            expect(named(rebuilt, GIANT)[field]).toEqual(value);
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("a supertype an Aura's static ability gives its host is re-derived on the rebuild; one no board source gave still refuses (CR 613.1d)", () => {
        const { state, botId } = board([
            { name: BEARS, owner: "me" },
            { name: SERUM, owner: "me", attachedTo: BEARS },
        ]);
        const live = named(state, BEARS).grantedSupertypes;
        expect(live?.map((g) => g.supertype)).toEqual(["Legendary"]);
        const liveMoves = describedMoves(state, botId);

        // Raw: the helper would strip the derived rows before the lowering.
        const { spec } = lowered(state, botId, true);
        const rebuilt = buildVerdictPosition(spec);
        expect(
            named(rebuilt, BEARS).grantedSupertypes?.map((g) => g.supertype)
        ).toEqual(["Legendary"]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        const orphan = board([{ name: BEARS, owner: "me" }]);
        named(orphan.state, BEARS).grantedSupertypes = [
            { supertype: "Legendary", sourceId: "indefinite" },
        ];
        const { notCaptured } = specFromState(orphan.state, {
            mySeatId: orphan.botId,
        });
        expect(notCaptured.map((n) => n.field)).toContain("grantedSupertypes");
    });

    it("a graveyard-functioning static's timestamp is re-minted on the rebuild (CR 613.7d)", () => {
        const { state, botId } = board([
            { name: "Anger", owner: "me", zone: "graveyard" },
        ]);
        expect(named(state, "Anger").zoneStaticSeq).toBeDefined();
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured.map((n) => n.field)).not.toContain("zoneStaticSeq");
        const rebuilt = buildStateFromScenario(state, spec);
        expect(named(rebuilt, "Anger").zoneStaticSeq).toBeDefined();
    });

    it("a player's hexproof until end of turn lowers instead of refusing, and the rebuild still refuses the Bolt at that player (CR 702.11c)", () => {
        const { state, botId } = board([]);
        state.players[1].keywordsUntilEndOfTurn = ["hexproof"];
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(spec.turnHistory?.opp?.keywordsUntilEndOfTurn).toEqual([
            "hexproof",
        ]);
        const rebuilt = buildVerdictPosition(spec);
        expect(rebuilt.players[1].keywordsUntilEndOfTurn).toEqual(["hexproof"]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The keyword is what bars the target: without it the rebuild offers
        // the Bolt at the opponent the live position refuses.
        delete spec.turnHistory!.opp!.keywordsUntilEndOfTurn;
        const bare = buildVerdictPosition(spec);
        expect(describedMoves(bare, bare.players[0].id)).not.toEqual(liveMoves);
    });

    it("a derived half's new turn drops `saddled` and keeps the lasting overlays (CR 702.171b)", () => {
        const spec = {
            cards: [
                {
                    name: GIANT,
                    owner: "opp" as const,
                    overlays: {
                        saddled: true as const,
                        monstrous: true as const,
                        subtypeAdds: ["Orc"],
                    },
                },
                {
                    name: BEARS,
                    owner: "opp" as const,
                    overlays: { saddled: true as const },
                },
            ],
            phase: "END_STEP" as const,
            activePlayer: "me" as const,
        };
        const half = deriveRightHalfPosition(
            { spec, seat: "me" },
            { kind: "step", detail: "next turn" },
            { kind: "step", phase: "PRECOMBAT_MAIN", activePlayer: "opp" }
        );
        const [giant, bears] = half.spec.cards;
        expect(giant.overlays).toEqual({
            monstrous: true,
            subtypeAdds: ["Orc"],
        });
        expect(bears.overlays).toBeUndefined();
    });

    it("a stored block keeps every well-formed field and drops a malformed one (ADR 0044 tolerant load)", () => {
        const stored = {
            cards: [
                {
                    name: GIANT,
                    owner: "opp",
                    overlays: {
                        subtypeAdds: ["Orc"],
                        monstrous: true,
                        saddled: true,
                        classLevel: 3,
                    },
                },
                {
                    name: BEARS,
                    owner: "opp",
                    overlays: {
                        subtypeAdds: [7],
                        monstrous: "yes",
                        classLevel: 1.5,
                        saddled: true,
                    },
                },
                { name: "Island", owner: "me", overlays: { classLevel: 0 } },
            ],
        };
        const [kept, partial, emptied] = normalizeScenarioSpec(stored).cards;
        expect(kept.overlays).toEqual(stored.cards[0].overlays);
        expect(partial.overlays).toEqual({ saddled: true });
        expect(emptied.overlays).toBeUndefined();
    });
});
