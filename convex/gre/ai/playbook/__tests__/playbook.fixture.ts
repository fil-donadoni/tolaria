// Shared fixtures of the Playbook root-preference tests (ADR 0187 Decision
// 2): the boards, the steering weight, and an entry built at a board's own
// position so it is the nearest entry and maps onto the move it names.

import { buildBladeState } from "../../blade/build";
import { matchesMove, seatPlayerId } from "../../blade/matcher";
import type { runBladeScenario } from "../../blade/runner";
import type { BladeScenario, MoveMatcher } from "../../blade/types";
import { enumerateRootMoves, moveKey } from "../../../search";
import { beginDominanceDecision, endDominanceDecision } from "../../dominance";
import type { SearchVariant } from "../../searchVariant";
import {
    PLAYBOOK_CALIBRATION_SCHEMA,
    playbookStoreCatalogues,
    playbookStoreDigest,
    type PlaybookCalibration,
} from "../calibration";
import { PLAYBOOK_CONTRACT_VERSION } from "../contract";
import {
    DEFAULT_PLAYBOOK_NEIGHBOURS,
    inMemoryPlaybook,
    playbookQuestionVectors,
} from "../inMemory";
import type { Playbook } from "../consult";
import { PLAYBOOK_ENTRY_SCHEMA, type PlaybookEntry } from "../types";

export const SEEDS = [1, 2, 3, 4, 5];

/** A curve at full confidence for an entry at the board's own position
 *  (confidence 1, issue #12048), over the store `entries` (a curve is read
 *  only over the store it names, issue #12062): `σ(30)` is 1 to nine
 *  places, so the pull is the whole `playbookRootWeight` — the steering
 *  tests read the weight as they did before the pull followed the
 *  confidence. */
export function fullPullCalibration(
    entries: readonly PlaybookEntry[]
): PlaybookCalibration {
    return {
        schema: PLAYBOOK_CALIBRATION_SCHEMA,
        contract: PLAYBOOK_CONTRACT_VERSION,
        k: DEFAULT_PLAYBOOK_NEIGHBOURS,
        intercept: 30,
        slope: 1,
        candidatesSlope: 0,
        counts: {
            entries: entries.length,
            units: 0,
            questions: 0,
            answered: 0,
            right: 0,
        },
        catalogueVersions: playbookStoreCatalogues(entries),
        entriesSha256: playbookStoreDigest(entries),
    };
}

/** An in-memory Playbook over `entries` whose proposals pull at full
 *  confidence (`fullPullCalibration`). */
export function fullPullPlaybook(entries: readonly PlaybookEntry[]): Playbook {
    return inMemoryPlaybook(
        entries,
        DEFAULT_PLAYBOOK_NEIGHBOURS,
        fullPullCalibration(entries)
    );
}

/** The weight the steering tests run at: on this board it buys the proposal
 *  visits, and the pick stays the search's (issue #12077). */
export const STEERING: SearchVariant = {
    name: "playbook-root-weight-1",
    evalWeights: { playbookRootWeight: 1 },
};

/** Three castable creatures and two lands: alone, the search casts a one-drop,
 *  the mana dork or the Savannah Lions. The two tie on the material tie-break,
 *  so which one wins is the refit's and the seed's, never a test's claim
 *  (issue #14650). The Grizzly Bears and `pass` lose that tie-break by far: a
 *  move the search would not make. */
export const THREE_CREATURES: BladeScenario = {
    label: "playbook: three castable creatures on an empty board",
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 2,
        libraryCount: 20,
        cards: [
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            { name: "Savannah Lions", owner: "me", zone: "hand" },
            { name: "Elvish Mystic", owner: "me", zone: "hand" },
        ],
    },
    bot: "me",
    budget: { iterations: 300 },
    tier: "must",
    seeds: SEEDS,
    expect: {
        moves: [
            { kind: "cast-spell", card: "Elvish Mystic" },
            { kind: "cast-spell", card: "Savannah Lions" },
        ],
    },
    note: "test fixture",
} as BladeScenario;

/** Lightning Bolt and an opponent at 3: Bolt to the face wins now. */
export const LETHAL_BOLT: BladeScenario = {
    label: "playbook: a Bolt to the face is lethal",
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 5,
        landCount: 1,
        libraryCount: 20,
        life: { opp: 3 },
        cards: [
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "battlefield",
                summoningSick: true,
            },
            { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ],
    },
    bot: "me",
    budget: { iterations: 300 },
    tier: "must",
    seeds: SEEDS,
    expect: {
        moves: [{ kind: "cast-spell", card: "Lightning Bolt", target: "opp" }],
    },
    note: "test fixture",
} as BladeScenario;

/** A land in hand and a creature it pays for: the creature's cast is a Bot
 *  decision the tree reaches only below the root, after the land drop. */
export const LAND_THEN_CREATURE: BladeScenario = {
    label: "playbook: a land drop opens a cast below the root",
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 1,
        libraryCount: 20,
        cards: [
            { name: "Forest", owner: "me", zone: "hand" },
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            { name: "Savannah Lions", owner: "me", zone: "hand" },
        ],
    },
    bot: "me",
    budget: { iterations: 120 },
    tier: "must",
    expect: { moves: [{ kind: "play-land", card: "Forest" }] },
    note: "test fixture",
} as BladeScenario;

export function rootMoves(scenario: BladeScenario) {
    const state = buildBladeState(scenario);
    const botId = seatPlayerId(state, scenario.bot);
    beginDominanceDecision();
    try {
        return { state, botId, moves: enumerateRootMoves(state, botId) };
    } finally {
        endDominanceDecision();
    }
}

/** One entry judged at `scenario`'s own position, whose right move is the
 *  root candidate `right` matches: its vectors are the question's, so it is
 *  the nearest entry (distance 0) and maps onto that candidate. */
export function entryProposing(
    scenario: BladeScenario,
    right: MoveMatcher
): PlaybookEntry {
    const { state, botId, moves } = rootMoves(scenario);
    const index = moves.findIndex((m) => matchesMove(state, m, right));
    if (index < 0) throw new Error(`no root move matches ${right.kind}`);
    return {
        schema: PLAYBOOK_ENTRY_SCHEMA,
        id: `pb1-test-${scenario.label}-${index}`,
        verdictId: `test-${index}`,
        position: { spec: scenario.spec, seat: scenario.bot },
        candidates: moves.map((m) => ({ key: moveKey(m), description: "" })),
        rightIndexes: [index],
        decisionClass: "unclassified",
        source: { id: "owner", kind: "owner" },
        game: null,
        catalogueVersion: "test",
        vectors: playbookQuestionVectors({ state, seatId: botId, moves }),
    };
}

/** The tree key of the Grizzly Bears cast at the three-creature root. */
export function bearsKey(state: ReturnType<typeof buildBladeState>): string {
    const { moves } = rootMoves(THREE_CREATURES);
    const bears = moves.find((m) =>
        matchesMove(state, m, { kind: "cast-spell", card: "Grizzly Bears" })
    );
    if (!bears) throw new Error("no Grizzly Bears cast at the root");
    return moveKey(bears);
}

export function picks(result: ReturnType<typeof runBladeScenario>): string[] {
    return result.seeds.map((s) => s.moveDescription);
}
