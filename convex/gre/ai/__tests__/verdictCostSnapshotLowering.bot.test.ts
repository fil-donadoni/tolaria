// Issue #12467 — a Bot decision taken while an activated ability waits on the
// stack lowers instead of refusing `stack-not-lowerable`, when the ability
// remembers what its cost paid (CR 602.2b, which applies CR 601.2b–i to an
// activation):
//
//  - the permanent SACRIFICED as its cost (CR 118.8), whose last known
//    characteristics the resolution reads (CR 608.2h: Freyalise Supplicant's
//    "damage equal to half the sacrificed creature's power") — lowered as the
//    `ability` entry's `additionalSacrificeSnapshot`;
//  - the permanent TAPPED as its cost (Station, CR 702.184a: "charge counters
//    equal to the tapped creature's power"), read live while it is on the
//    battlefield and by its last known power once it has left — lowered as the
//    entry's `costTapped`.
//
// Each live position is built by the ENGINE: the opponent's activation is a
// move the production enumerator offered, applied through the search's own
// `applyMoveInSearch`; the opponent receives priority after activating
// (CR 117.3c) and passes it, so the Bot decides with the ability waiting.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import {
    stackFingerprint,
    stackRebuildMismatch,
    type SeatOf,
} from "../verdicts/stackFingerprint";
import { applyMoveInSearch } from "../../search";
import { enumerateMoves, type Move } from "../../moves";
import { describeMove } from "../../describeMove";
import { specFromState } from "../../scenarioBuilder";
import { removePermanentTo, resolveTopOfStack } from "../../state";
import { CHARGE_COUNTER } from "../../../cards/abilities/station";
import { normalizeScenarioSpec } from "../../../debugScenarioSpec";
import { getCardByName } from "../../../cards";
import type { CardInstanceState, GameState, StackItem } from "../../state";

const SUPPLICANT = "Freyalise Supplicant";
const DRAGON = "Shivan Dragon";
const STATION_CARD = "Deep Space 9";
const BEARS = "Grizzly Bears";
const OX = "Trained Armodon";

function seatsOf(state: GameState, botId: string): SeatOf {
    return (playerId) =>
        playerId === botId
            ? "me"
            : state.players.some((p) => p.id === playerId)
              ? "opp"
              : null;
}

/** A built state's cards carry the definition id only, never its name. */
function isNamed(card: CardInstanceState, name: string): boolean {
    return (card.card as { id?: string }).id === getCardByName(name).id;
}

function named(state: GameState, name: string) {
    for (const player of state.players) {
        const card = player.battlefield.find((c) => isNamed(c, name));
        if (card) return card;
    }
    throw new Error(`no ${name} on the battlefield`);
}

/** The opponent's one enumerated activation of `abilityId` from `source`
 *  that `accept` admits, applied through the search's own applier; the Bot
 *  then holds priority over it. */
function oppActivates(
    state: GameState,
    sourceName: string,
    accept: (move: Extract<Move, { kind: "activate-ability" }>) => boolean
): { state: GameState; botId: string } {
    const [bot, opp] = state.players;
    const source = named(state, sourceName);
    state.priorityPlayerId = opp.id;
    const move = enumerateMoves(state, opp.id).find(
        (m): m is Extract<Move, { kind: "activate-ability" }> =>
            m.kind === "activate-ability" &&
            m.cardInstanceId === source.id &&
            accept(m)
    );
    expect(move, `the opponent's ${sourceName} activation`).toBeDefined();
    applyMoveInSearch(state, opp.id, move!);
    // CR 117.3c — the activator holds priority after activating; it passes.
    state.priorityPlayerId = bot.id;
    return { state, botId: bot.id };
}

/** The opponent's main phase: they activate Freyalise Supplicant at the Bot,
 *  sacrificing Shivan Dragon (CR 118.8), so the item holds the Dragon's last
 *  known power, 5; the Bot, holding a Bolt, decides whether to respond. */
function supplicantPosition(): { state: GameState; botId: string } {
    const state = buildVerdictPosition({
        cards: [
            { name: SUPPLICANT, owner: "opp" },
            { name: DRAGON, owner: "opp" },
            { name: "Mountain", owner: "me" },
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "opp",
        landCount: 0,
        libraryCount: 20,
    });
    const botId = state.players[0].id;
    const live = oppActivates(state, SUPPLICANT, (m) =>
        m.targets.some((t) => t.type === "player" && t.id === botId)
    );
    const item = live.state.stack[0];
    expect(item.additionalSacrificeSnapshot?.power).toBe(5);
    expect(
        live.state.players[1].graveyard.some((c) => isNamed(c, DRAGON))
    ).toBe(true);
    return live;
}

/** The opponent's main phase: they station Deep Space 9, tapping Trained
 *  Armodon (power 3) — the item records it as `costTapped`; the Bot, holding
 *  a Bolt, decides whether to respond. */
function stationPosition(): { state: GameState; botId: string } {
    const state = buildVerdictPosition({
        cards: [
            { name: STATION_CARD, owner: "opp" },
            { name: OX, owner: "opp" },
            { name: BEARS, owner: "opp" },
            { name: "Mountain", owner: "me" },
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        activePlayer: "opp",
        landCount: 0,
        libraryCount: 20,
    });
    const oxId = named(state, OX).id;
    const live = oppActivates(state, STATION_CARD, (m) =>
        (m.costPicks?.tapOtherIds ?? []).includes(oxId)
    );
    expect(live.state.stack[0].costTapped?.id).toBe(oxId);
    return live;
}

function lower(state: GameState, botId: string) {
    withoutUncapturedState(state);
    const [first] = candidateMoves(state, botId);
    return lowerDecision(state, botId, describeMove(first, state));
}

/** The acceptance: a candidate list, not a refusal — `lowerDecision` refuses
 *  `different-decision` unless the rebuilt list equals the live one move for
 *  move — and the rebuilt stack fingerprints as the live one. */
function expectJudgeable(state: GameState, botId: string) {
    const outcome = lower(state, botId);
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    expect(outcome.lowered.candidates.length).toBeGreaterThan(1);
    const rebuilt = buildVerdictPosition(outcome.lowered.spec);
    expect(
        stackFingerprint(rebuilt, seatsOf(rebuilt, rebuilt.players[0].id))
    ).toEqual(stackFingerprint(state, seatsOf(state, botId)));
    return { spec: outcome.lowered.spec, rebuilt };
}

function life(state: GameState, seat: 0 | 1): number {
    return state.players[seat].life;
}

describe("an activated ability's sacrifice snapshot lowers (CR 118.8 / 602.2b / 608.2h)", () => {
    it("lowers instead of refusing stack-not-lowerable, and the rebuilt candidate list equals the live one", () => {
        const { state, botId } = supplicantPosition();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain("lki{");
        expectJudgeable(state, botId);
    });

    it("declares the snapshot on the ability entry, the victim named in its graveyard", () => {
        const { state, botId } = supplicantPosition();
        const { spec } = expectJudgeable(state, botId);
        const entry = spec.stack![0];
        expect(entry.kind).toBe("ability");
        expect(entry.additionalSacrificeSnapshot).toMatchObject({
            card: { zone: "graveyard", name: DRAGON, seat: "opp" },
            power: 5,
        });
        // The stored spec keeps it: the normalizer admits it on an ability.
        expect(
            normalizeScenarioSpec(spec)?.stack?.[0].additionalSacrificeSnapshot
        ).toEqual(entry.additionalSacrificeSnapshot);
    });

    it("resolves on the rebuilt board to the same damage — half the sacrificed creature's power", () => {
        const { state, botId } = supplicantPosition();
        const { rebuilt } = expectJudgeable(state, botId);
        const liveBefore = life(state, 0);
        const rebuiltBefore = life(rebuilt, 0);
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        // CR 107.1a — half of 5, rounded down.
        expect(liveBefore - life(state, 0)).toBe(2);
        expect(rebuiltBefore - life(rebuilt, 0)).toBe(2);
    });

    it("refuses a rebuild that LOST the snapshot", () => {
        const { state, botId } = supplicantPosition();
        const { rebuilt } = expectJudgeable(state, botId);
        const rebuiltSeats = seatsOf(rebuilt, rebuilt.players[0].id);
        expect(
            stackRebuildMismatch(
                state,
                seatsOf(state, botId),
                rebuilt,
                rebuiltSeats
            )
        ).toBe(null);
        delete (rebuilt.stack[0] as StackItem).additionalSacrificeSnapshot;
        expect(
            stackRebuildMismatch(
                state,
                seatsOf(state, botId),
                rebuilt,
                rebuiltSeats
            )
        ).toContain("stack index 0");
    });
});

describe("an activated ability's tapped permanent lowers (CR 602.2b / 702.184a / 608.2h)", () => {
    it("lowers instead of refusing stack-not-lowerable, naming the tapped permanent on the battlefield", () => {
        const { state, botId } = stationPosition();
        const [line] = stackFingerprint(state, seatsOf(state, botId));
        expect(line).toContain(`tapped[bf:opp ${OX}`);
        const { spec } = expectJudgeable(state, botId);
        expect(spec.stack![0].costTapped).toEqual({
            card: { zone: "battlefield", name: OX, seat: "opp" },
        });
        expect(normalizeScenarioSpec(spec)?.stack?.[0].costTapped).toEqual(
            spec.stack![0].costTapped
        );
    });

    it("resolves on the rebuilt board to the same charge — the tapped creature's power", () => {
        const { state, botId } = stationPosition();
        const { rebuilt } = expectJudgeable(state, botId);
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        expect(named(state, STATION_CARD).counters?.[CHARGE_COUNTER]).toBe(3);
        expect(named(rebuilt, STATION_CARD).counters?.[CHARGE_COUNTER]).toBe(3);
    });

    it("once the tapped creature has left, carries its last known power and resolves to it", () => {
        const { state, botId } = stationPosition();
        // CR 608.2h — the creature dies with the ability waiting; the
        // departure funnel stamps its last known power on the item.
        removePermanentTo(state, named(state, OX).id, "graveyard");
        expect(state.stack[0].costTapped?.lkiPower).toBe(3);
        const { spec, rebuilt } = expectJudgeable(state, botId);
        expect(spec.stack![0].costTapped).toMatchObject({ lkiPower: 3 });
        resolveTopOfStack(state);
        resolveTopOfStack(rebuilt);
        expect(named(state, STATION_CARD).counters?.[CHARGE_COUNTER]).toBe(3);
        expect(named(rebuilt, STATION_CARD).counters?.[CHARGE_COUNTER]).toBe(3);
    });

    it("refuses a rebuild that LOST the tapped permanent", () => {
        const { state, botId } = stationPosition();
        const { rebuilt } = expectJudgeable(state, botId);
        delete (rebuilt.stack[0] as StackItem).costTapped;
        expect(
            stackRebuildMismatch(
                state,
                seatsOf(state, botId),
                rebuilt,
                seatsOf(rebuilt, rebuilt.players[0].id)
            )
        ).toContain("stack index 0");
    });
});

describe("a key the spec has no field for is refused once, by name — never again as snapshot drift", () => {
    it("names a residue key on an ability item as itself, not also as `snapshot:<key>`", () => {
        const { state, botId } = supplicantPosition();
        // A key no entry carries, standing for the item-only announcement
        // fields the source permanent never holds (`grantedSourceCardId`,
        // `sourceLki`): the item carries it, the source does not.
        (state.stack[0] as StackItem).grantedSourceCardId = "granting-card";
        const { stackBlockers } = specFromState(state, { mySeatId: botId });
        expect(stackBlockers.map((b) => b.field)).toEqual([
            "grantedSourceCardId",
        ]);
    });
});

describe("only an activation taps a permanent for its cost (CR 602.2b)", () => {
    it("drops a `costTapped` declared on a spell, and the builder refuses it", () => {
        const { state, botId } = stationPosition();
        const { spec } = expectJudgeable(state, botId);
        const costTapped = spec.stack![0].costTapped!;
        const onSpell = {
            ...spec,
            stack: [
                {
                    kind: "spell" as const,
                    name: "Lightning Bolt",
                    controller: "me" as const,
                    targets: [
                        { kind: "player" as const, seat: "opp" as const },
                    ],
                    costTapped,
                },
            ],
        };
        expect(normalizeScenarioSpec(onSpell)?.stack).toBeUndefined();
        expect(() => buildVerdictPosition(onSpell)).toThrow(/costTapped/);
    });
});
