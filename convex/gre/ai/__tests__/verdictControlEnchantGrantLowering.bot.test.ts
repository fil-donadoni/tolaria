// Issue #12835 — a Bot decision on a board holding one of the instance-keyed
// overlays a resolved effect left lowers with it instead of refusing
// `state-not-captured`:
//
//  - `controlChanges` — CR 613.1b / 611.2b: the layer-2 control ledger, lowered
//    into `overlays.control` with the card's owner and the controller layer 2
//    starts from (CR 108.3), each row's source a zone reference;
//  - `sourceTappedPTMods` — CR 611.2b: P/T held "for as long as [the source]
//    remains tapped", lowered into `overlays.sourceTappedPT`;
//  - `grantedEnchantRestriction` — CR 303.4: an enchant clause granted with the
//    Aura subtype, its host form a zone reference;
//  - a player's `grantedAbilities` — CR 113.1b: an activated ability granted
//    to a player until a duration (Channel), lowered into
//    `spec.grantedAbilities`.
//
// And the shapes the spec cannot carry refuse by name.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { specFromState } from "../../scenarioBuilder";
import { getEffectivePower, getEffectiveToughness } from "../../layers";
import {
    applyControlChange,
    resolveEnchantRestriction,
    revertControlChange,
    type CardInstanceState,
    type GameState,
} from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const GIANT = "Hill Giant";
const ALADDIN = "Aladdin";
const BATTLE_GEAR = "Ashnod's Battle Gear";
const CHANNEL_ID = "c1862c47-71cc-45a3-8805-a5ddc62e55ea";

/** `me`'s precombat main, with a Bolt, a Terror, a Mountain and a Swamp
 *  beside whatever the caller adds, so the decision has more than one
 *  candidate. */
function board(cards: ScenarioCard[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "control, enchant-clause and ability-grant lowering fixture",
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

/** The spec through the stored-document normalizer, as a saved scenario is. */
function stored(spec: ScenarioSpec): ScenarioSpec {
    return normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));
}

/** CR 613.1b — `me` gained control of the opponent's Giant on an earlier
 *  turn, "for as long as you control Aladdin" (CR 611.2b). */
function stealGiant(state: GameState, botId: string): CardInstanceState {
    const giant = named(state, GIANT);
    const aladdin = named(state, ALADDIN);
    applyControlChange(state, giant.id, botId, aladdin.id, {
        kind: "controller-controls-source",
        controllerId: botId,
    });
    // An earlier turn's steal: the CR 302.6 break and the turn's ledger are
    // behind it.
    giant.isSummoningSick = false;
    state.controlChangedThisTurn = undefined;
    return giant;
}

describe("control changes, source-tapped P/T, granted enchant clauses and player ability grants lower (issue #12835)", () => {
    it("a creature stolen for as long as its thief controls Aladdin lowers its control ledger, and comes back owned by the opponent (CR 613.1b / 611.2b / 108.3)", () => {
        const { state, botId } = board([{ name: ALADDIN, owner: "me" }]);
        const oppId = state.players[1].id;
        const giant = stealGiant(state, botId);
        expect(giant.controllerId).toBe(botId);
        expect(giant.ownerId).toBe(oppId);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT)!;
        expect(entry.owner).toBe("me");
        expect(entry.overlays).toEqual({
            control: {
                owner: "opp",
                base: "opp",
                changes: [
                    {
                        controller: "me",
                        previous: "opp",
                        source: {
                            zone: "battlefield",
                            name: ALADDIN,
                            seat: "me",
                        },
                        condition: {
                            kind: "controller-controls-source",
                            controller: "me",
                        },
                    },
                ],
            },
        });
        expect(stored(spec).cards.find((c) => c.name === GIANT)).toEqual(entry);

        const rebuilt = buildVerdictPosition(spec);
        const meId = rebuilt.players[0].id;
        const rebuiltOpp = rebuilt.players[1].id;
        const rebuiltGiant = named(rebuilt, GIANT);
        const rebuiltAladdin = named(rebuilt, ALADDIN);
        expect(rebuilt.players[0].battlefield).toContain(rebuiltGiant);
        expect(rebuiltGiant.ownerId).toBe(rebuiltOpp);
        expect(rebuiltGiant.controllerId).toBe(meId);
        expect(rebuiltGiant.baseControllerId).toBe(rebuiltOpp);
        expect(rebuiltGiant.isSummoningSick).toBe(false);
        const rows = rebuiltGiant.controlChanges ?? [];
        expect(
            rows.map((r) => ({ ...r, seq: typeof r.seq === "number" }))
        ).toEqual([
            {
                auraId: rebuiltAladdin.id,
                previousControllerId: rebuiltOpp,
                controllerId: meId,
                seq: true,
                condition: {
                    kind: "controller-controls-source",
                    controllerId: meId,
                },
            },
        ]);
        expect(describedMoves(rebuilt, meId)).toEqual(liveMoves);

        // The ledger is what hands it back: its row reverted, the Giant
        // returns to its owner's battlefield.
        revertControlChange(rebuilt, rebuiltGiant.id, rebuiltAladdin.id);
        expect(rebuilt.players[1].battlefield).toContain(rebuiltGiant);
    });

    it("an until-end-of-turn steal lowers its duration and its tap-on-loss rider (CR 611.2a / 701.26a)", () => {
        const { state, botId } = board([{ name: ALADDIN, owner: "me" }]);
        const giant = named(state, GIANT);
        applyControlChange(
            state,
            giant.id,
            botId,
            named(state, ALADDIN).id,
            undefined,
            { duration: { phase: "end-of-turn" }, tapOnLoss: true }
        );
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        expect(
            spec.cards.find((c) => c.name === GIANT)?.overlays?.control?.changes
        ).toEqual([
            {
                controller: "me",
                previous: "opp",
                source: { zone: "battlefield", name: ALADDIN, seat: "me" },
                duration: { phase: "end-of-turn" },
                tapOnLoss: true,
            },
        ]);
        const rebuilt = buildVerdictPosition(spec);
        const row = named(rebuilt, GIANT).controlChanges?.[0];
        expect(row?.duration).toEqual({ phase: "end-of-turn" });
        expect(row?.tapOnLoss).toBe(true);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a creature that changed hands twice lowers both rows in timestamp order, and the rebuild re-mints them in that order (CR 613.7)", () => {
        const { state, botId } = board([
            { name: ALADDIN, owner: "me" },
            { name: BATTLE_GEAR, owner: "opp" },
        ]);
        const oppId = state.players[1].id;
        const giant = stealGiant(state, botId);
        // The opponent takes it back with a later change of its own.
        applyControlChange(
            state,
            giant.id,
            oppId,
            named(state, BATTLE_GEAR).id
        );
        giant.isSummoningSick = false;
        state.controlChangedThisTurn = undefined;
        expect(giant.controllerId).toBe(oppId);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT)!;
        expect(entry.owner).toBe("opp");
        expect(
            entry.overlays?.control?.changes.map((c) => [
                c.source.name,
                c.previous,
                c.controller,
            ])
        ).toEqual([
            [ALADDIN, "opp", "me"],
            [BATTLE_GEAR, "me", "opp"],
        ]);
        const rebuilt = buildVerdictPosition(spec);
        const rebuiltGiant = named(rebuilt, GIANT);
        expect(rebuilt.players[1].battlefield).toContain(rebuiltGiant);
        const rows = rebuiltGiant.controlChanges ?? [];
        expect(rows.map((r) => r.auraId)).toEqual([
            named(rebuilt, ALADDIN).id,
            named(rebuilt, BATTLE_GEAR).id,
        ]);
        expect(rows[0].seq!).toBeLessThan(rows[1].seq!);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a control row whose source the spec cannot place refuses by name (CR 613.1b)", () => {
        const { state, botId } = board([]);
        applyControlChange(state, named(state, GIANT).id, botId, "gone-1");
        expect(uncaptured(state, botId)).toContain("controlChanges");
    });

    it("a creature pumped for as long as a tapped artifact stays tapped lowers the mod, and keeps its P/T on the rebuild (CR 611.2b)", () => {
        const { state, botId } = board([
            { name: BATTLE_GEAR, owner: "me", tapped: true },
        ]);
        const giant = named(state, GIANT);
        giant.sourceTappedPTMods = [
            { power: 2, toughness: -2, sourceId: named(state, BATTLE_GEAR).id },
        ];
        expect(getEffectiveToughness(state, giant)).toBe(1);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT)!;
        expect(entry.overlays).toEqual({
            sourceTappedPT: [
                {
                    power: 2,
                    toughness: -2,
                    source: {
                        zone: "battlefield",
                        name: BATTLE_GEAR,
                        seat: "me",
                    },
                },
            ],
        });
        expect(stored(spec).cards.find((c) => c.name === GIANT)).toEqual(entry);
        const rebuilt = buildVerdictPosition(spec);
        const rebuiltGiant = named(rebuilt, GIANT);
        expect(rebuiltGiant.sourceTappedPTMods).toEqual([
            {
                power: 2,
                toughness: -2,
                sourceId: named(rebuilt, BATTLE_GEAR).id,
            },
        ]);
        expect(getEffectivePower(rebuilt, rebuiltGiant)).toBe(5);
        expect(getEffectiveToughness(rebuilt, rebuiltGiant)).toBe(1);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a source-tapped mod naming a source the spec cannot place refuses by name (CR 611.2b)", () => {
        const { state, botId } = board([]);
        named(state, GIANT).sourceTappedPTMods = [
            { power: 1, toughness: 1, sourceId: "gone-1" },
        ];
        expect(uncaptured(state, botId)).toContain("sourceTappedPTMods");
    });

    it("an Aura granted an enchant clause naming its host lowers it, and the rebuilt clause names the rebuilt host (CR 303.4 / 702.5a)", () => {
        const { state, botId } = board([
            { name: "Grizzly Bears", owner: "me" },
            {
                name: "Holy Strength",
                owner: "me",
                attachedTo: "Grizzly Bears",
            },
        ]);
        const aura = named(state, "Holy Strength");
        const bears = named(state, "Grizzly Bears");
        aura.grantedEnchantRestriction = {
            types: ["Creature"],
            hostId: bears.id,
        };
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === "Holy Strength")!;
        expect(entry.overlays).toEqual({
            enchantRestriction: {
                types: ["Creature"],
                host: {
                    zone: "battlefield",
                    name: "Grizzly Bears",
                    seat: "me",
                },
            },
        });
        expect(
            stored(spec).cards.find((c) => c.name === "Holy Strength")
        ).toEqual(entry);
        const rebuilt = buildVerdictPosition(spec);
        const rebuiltAura = named(rebuilt, "Holy Strength");
        const rebuiltBears = named(rebuilt, "Grizzly Bears");
        expect(rebuiltAura.grantedEnchantRestriction).toEqual({
            types: ["Creature"],
            hostId: rebuiltBears.id,
        });
        expect(resolveEnchantRestriction(rebuiltAura)).toContainEqual({
            types: ["Creature"],
            hostId: rebuiltBears.id,
        });
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("a player granted Channel's ability until end of turn lowers the grant, and the rebuild still offers it (CR 113.1b / 611.2a)", () => {
        const { state, botId } = board([]);
        state.players[0].grantedAbilities = [
            {
                id: "grant-1",
                sourceCardId: CHANNEL_ID,
                abilityId: "channel-mana",
                duration: { phase: "end-of-turn" },
                grantedAtTurn: 5,
            },
        ];
        state.nextGrantSeq = 1;
        const liveMoves = describedMoves(state, botId);
        expect(liveMoves.some((m) => m.includes("Channel"))).toBe(true);

        const { spec } = lowered(state, botId);
        expect(spec.grantedAbilities).toEqual([
            {
                player: "me",
                card: "Channel",
                abilityId: "channel-mana",
                duration: { phase: "end-of-turn" },
                grantedAtTurn: 5,
            },
        ]);
        expect(stored(spec).grantedAbilities).toEqual(spec.grantedAbilities);
        const rebuilt = buildVerdictPosition(spec);
        const grants = rebuilt.players[0].grantedAbilities ?? [];
        expect(grants.map(({ id: _id, ...rest }) => rest)).toEqual([
            {
                sourceCardId: CHANNEL_ID,
                abilityId: "channel-mana",
                duration: { phase: "end-of-turn" },
                grantedAtTurn: 5,
            },
        ]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The grant is what offers the move.
        delete spec.grantedAbilities;
        const bare = buildVerdictPosition(spec);
        expect(describedMoves(bare, bare.players[0].id)).not.toEqual(liveMoves);
    });
});
