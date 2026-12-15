// Issue #12715 — a Bot decision on a board holding one of the layer 3-4
// LEDGERS a resolved effect left on a permanent lowers with it instead of
// refusing `state-not-captured`. Each ledger is the effect itself (the rebuild
// places the permanent and never resolves the effect again), each row carries
// the CR 613.7 timestamp it resolved at, and the layer derivation replays the
// rows in that order:
//
//  - `supertypeHolds` — CR 205.4a: "becomes snow" / "is no longer snow"
//    (Arcum's Weathervane), with its derived `grantedSupertypes` /
//    `removedSupertypes`;
//  - `typeLineHolds` — CR 205.1a: a one-shot card-type SET (the DSK
//    "Enduring" cycle's "it's an enchantment");
//  - `textChangeHolds` — CR 612.2: a text change (Magical Hack's land word).
//
// And the `animation` record: CR 400.7 ends it as the permanent leaves, so a
// record off the battlefield is a defect the lowering refuses by name, as it
// refuses a record that cannot say what P/T it set.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { syncLayers2to5 } from "../../layers2to5";
import { applyIndefiniteSupertypeMutation } from "../../snow";
import {
    allocStaticTimestamp,
    applyCardTypeSet,
    type CardInstanceState,
    type GameState,
} from "../../state";
import type { CardType, TextChange } from "../../../cards/types";
import {
    normalizeScenarioSpec,
    type ScenarioCard,
} from "../../../debugScenarioSpec";

const BEARS = "Grizzly Bears";
const GIANT = "Hill Giant";

/** `me`'s precombat main, with a Bolt and a Mountain beside whatever the
 *  caller adds, so the decision has more than one candidate. */
function board(cards: ScenarioCard[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "overlay ledgers lowering fixture",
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

/** CR 205.4a — what `SpellContext.setSupertype` writes. */
function setSupertype(
    state: GameState,
    card: CardInstanceState,
    supertype: string,
    present: boolean
): void {
    applyIndefiniteSupertypeMutation(
        card,
        supertype,
        present,
        allocStaticTimestamp(state)
    );
    syncLayers2to5(state);
}

/** CR 205.1a — what `SpellContext.setCardTypes` writes. */
function setCardTypes(
    state: GameState,
    card: CardInstanceState,
    types: CardType[]
): void {
    applyCardTypeSet(card, types, allocStaticTimestamp(state));
    syncLayers2to5(state);
}

/** CR 612.2 — what `SpellContext.addTextChange` writes on a permanent. */
function addTextChange(
    state: GameState,
    card: CardInstanceState,
    change: TextChange
): void {
    card.textChangeHolds = (card.textChangeHolds ?? []).concat([
        { change, seq: allocStaticTimestamp(state) },
    ]);
    syncLayers2to5(state);
}

describe("layer 3-4 ledgers on an object lower (issue #12715)", () => {
    it("a creature that became an enchantment lowers instead of refusing, and the rebuild still refuses the Bolt at it (CR 205.1a / 613.1d)", () => {
        const { state, botId } = board([]);
        const giant = named(state, GIANT);
        setCardTypes(state, giant, ["Enchantment"]);
        expect(giant.types).toEqual(["Enchantment"]);
        const liveMoves = describedMoves(state, botId);

        const { spec, dropped } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT);
        expect(entry?.overlays).toEqual({ typeLineSets: [["Enchantment"]] });
        // The lowered set is part of the drift baseline, not a drift.
        expect(dropped.filter((d) => d.startsWith(`${GIANT} (opp)`))).toEqual(
            []
        );
        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, GIANT).types).toEqual(["Enchantment"]);
        expect(
            named(rebuilt, GIANT).typeLineHolds?.map((h) => h.types)
        ).toEqual([["Enchantment"]]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The set is what bars the target: without it the rebuild offers the
        // Bolt at a creature the live board does not have.
        delete entry!.overlays;
        const bare = buildVerdictPosition(spec);
        expect(describedMoves(bare, bare.players[0].id)).not.toEqual(liveMoves);
    });

    it("a land whose land word was changed lowers instead of refusing, and taps for the same colour on the rebuild (CR 612.2)", () => {
        // A blue spell beside the Bolt: the changed land pays for it alone.
        const { state, botId } = board([
            { name: "Ancestral Recall", owner: "me", zone: "hand" },
        ]);
        const change: TextChange = {
            kind: "land-type",
            from: "Mountain",
            to: "Island",
        };
        addTextChange(state, named(state, "Mountain"), change);
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === "Mountain");
        expect(entry?.overlays).toEqual({ textChanges: [change] });
        const rebuilt = buildVerdictPosition(spec);
        expect(
            named(rebuilt, "Mountain").textChangeHolds?.map((h) => h.change)
        ).toEqual([change]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The change is what turns the red into blue: without it the rebuild
        // offers the Bolt instead of the Recall.
        delete entry!.overlays;
        const bare = buildVerdictPosition(spec);
        expect(describedMoves(bare, bare.players[0].id)).not.toEqual(liveMoves);
    });

    it("a supertype a resolved effect added, then removed, lowers in timestamp order with its derived output (CR 205.4a / 613.7)", () => {
        const { state, botId } = board([]);
        const giant = named(state, GIANT);
        setSupertype(state, giant, "Legendary", true);
        setSupertype(state, giant, "Snow", true);
        setSupertype(state, giant, "Legendary", false);
        const live = {
            granted: giant.grantedSupertypes?.map((g) => g.supertype),
            removed: giant.removedSupertypes?.map((r) => r.supertype),
        };
        expect(live).toEqual({ granted: ["Snow"], removed: ["Legendary"] });
        const liveMoves = describedMoves(state, botId);

        const { spec } = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT);
        expect(entry?.overlays).toEqual({
            supertypeChanges: [
                { add: ["Legendary"] },
                { add: ["Snow"] },
                { remove: ["Legendary"] },
            ],
        });
        const rebuilt = buildVerdictPosition(spec);
        const rebuiltGiant = named(rebuilt, GIANT);
        expect({
            granted: rebuiltGiant.grantedSupertypes?.map((g) => g.supertype),
            removed: rebuiltGiant.removedSupertypes?.map((r) => r.supertype),
        }).toEqual(live);
        const seqs = (rebuiltGiant.supertypeHolds ?? []).map((h) => h.seq);
        expect(seqs).toEqual(seqs.slice().sort((a, b) => a - b));
        expect(new Set(seqs).size).toBe(3);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("derived supertype output with no ledger and no board source behind it still refuses (CR 613.1d)", () => {
        const { state, botId } = board([]);
        named(state, GIANT).grantedSupertypes = [
            { supertype: "Legendary", sourceId: "indefinite" },
        ];
        expect(uncaptured(state, botId)).toContain("grantedSupertypes");
    });

    it("a token keeps its ledgers through the token placement path", () => {
        const { state } = board([]);
        const spec = specFromState(state, {
            mySeatId: state.players[0].id,
        }).spec;
        spec.cards.push({
            name: "Wasp",
            owner: "me",
            token: true,
            overlays: {
                typeLineSets: [["Artifact"]],
                supertypeChanges: [{ add: ["Snow"] }],
            },
        });
        const rebuilt = buildStateFromScenario(state, spec);
        const wasp = rebuilt.players[0].battlefield.find((c) => c.isToken);
        expect(wasp?.types).toEqual(["Artifact"]);
        expect(wasp?.grantedSupertypes?.map((g) => g.supertype)).toEqual([
            "Snow",
        ]);
    });

    it("an animation record on a card OFF the battlefield refuses by name: CR 400.7 ended it with the object", () => {
        const { state, botId } = board([
            { name: BEARS, owner: "me", zone: "graveyard" },
        ]);
        named(state, BEARS).animation = {
            savedPower: 2,
            savedToughness: 2,
            setPower: 1,
            setToughness: 1,
            addedCreatureType: false,
            seq: 1,
        };
        expect(uncaptured(state, botId)).toContain("animation");
    });

    it("an animation record that cannot say what P/T it set refuses by name", () => {
        const { state, botId } = board([
            { name: "Mishra's Factory", owner: "me" },
        ]);
        const factory = named(state, "Mishra's Factory");
        factory.types = factory.types.concat(["Creature"]);
        factory.animation = {
            savedPower: undefined,
            savedToughness: undefined,
            addedCreatureType: true,
            seq: 1,
        };
        expect(uncaptured(state, botId)).toContain("animation");
    });

    it("a stored block keeps every well-formed ledger and drops a malformed row (ADR 0044 tolerant load)", () => {
        const stored = {
            cards: [
                {
                    name: GIANT,
                    owner: "opp",
                    overlays: {
                        supertypeChanges: [
                            { add: ["Snow"] },
                            { remove: ["Legendary"] },
                        ],
                        typeLineSets: [["Artifact", "Creature"]],
                        textChanges: [
                            { kind: "color-word", from: "red", to: "blue" },
                        ],
                    },
                },
                {
                    name: BEARS,
                    owner: "opp",
                    overlays: {
                        supertypeChanges: [{ add: [3] }, {}],
                        typeLineSets: [["Sorcerer"]],
                        textChanges: [{ kind: "rules", from: "a", to: "b" }],
                        monstrous: true,
                    },
                },
            ],
        };
        const [kept, partial] = normalizeScenarioSpec(stored).cards;
        expect(kept.overlays).toEqual(stored.cards[0].overlays);
        expect(partial.overlays).toEqual({ monstrous: true });
    });
});
