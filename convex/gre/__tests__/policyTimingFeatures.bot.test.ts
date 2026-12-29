// Two tactical features of the 1-ply policy (issue #8701): spell timing across
// combat (`combatReserve`) and the enters-tapped land on an idle turn
// (`landTempo`). Each asserts the SIGN of a gap at one position, one ply deep —
// the number the rollout default policy and the PUCT prior rank candidates by.
// The search's rollouts do not separate the two candidates robustly; the sign
// is decided here. The second position of each is a blade entry. Each gap is a term weight alone (`combatReserveWeight`,
// `landTempoWeight`), so only the sign is asserted and a refit is no red.
import { describe, expect, it } from "vitest";
import { buildBladeState } from "../ai/blade/build";
import { seatPlayerId } from "../ai/blade/matcher";
import { BLADE_SCENARIOS } from "../ai/blade/scenarios";
import type { BladeScenario } from "../ai/blade/types";
import { candidateFeatures } from "../ai/verdicts/evalPairs";
import type { FeatureVector } from "../ai/verdicts/features";
import { describeMove } from "../describeMove";
import { enumerateMoves } from "../moves";
import type { GameState } from "../state";

const COMBAT_HALF = "combat reserve pair: casts the creature after combat";
const LAND_HALF =
    "land tempo pair: plays the untapped land when it makes a spell castable this turn";

/** The combat half's board, before combat: the trick still has an attack to
 *  back. */
const COMBAT_ANCHOR: BladeScenario = {
    label: "a creature cast precombat taps out of the held trick",
    spec: {
        cards: [
            { name: "Grizzly Bears", owner: "me", zone: "hand" },
            { name: "Giant Growth", owner: "me", zone: "hand" },
            { name: "Forest", owner: "me", zone: "battlefield" },
            { name: "Swamp", owner: "me", zone: "battlefield" },
            {
                name: "Grizzly Bears",
                owner: "me",
                zone: "battlefield",
                summoningSick: false,
            },
            {
                name: "Grizzly Bears",
                owner: "opp",
                zone: "battlefield",
                summoningSick: false,
            },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 4,
        libraryCount: 20,
    },
    bot: "me",
    budget: { iterations: 1 },
    tier: "must",
    expect: { mustNot: [{ kind: "cast-spell", card: "Grizzly Bears" }] },
};

/** The land half's board without the Giant Spider: the turn has no use for a
 *  fourth untapped mana. */
const LAND_ANCHOR: BladeScenario = {
    label: "an enters-tapped land on an idle turn",
    spec: {
        cards: [
            { name: "Forest", owner: "me", zone: "hand" },
            { name: "Shivan Oasis", owner: "me", zone: "hand" },
            { name: "Forest", owner: "me", zone: "battlefield" },
            { name: "Forest", owner: "me", zone: "battlefield" },
            { name: "Forest", owner: "me", zone: "battlefield" },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 4,
        libraryCount: 20,
    },
    bot: "me",
    budget: { iterations: 1 },
    tier: "must",
    expect: { moves: [{ kind: "play-land", card: "Shivan Oasis" }] },
};

function bladePosition(at: string | BladeScenario): {
    state: GameState;
    bot: string;
} {
    const scenario =
        typeof at === "string"
            ? BLADE_SCENARIOS.find((s) => s.label === at)
            : at;
    if (!scenario) throw new Error(`blade entry missing: ${String(at)}`);
    const state = buildBladeState(scenario);
    return { state, bot: seatPlayerId(state, scenario.bot) };
}

/** The 1-ply features of the move `describeMove` renders as `text`. */
function features(state: GameState, bot: string, text: string): FeatureVector {
    const move = enumerateMoves(state, bot).find(
        (m) => describeMove(m, state) === text
    );
    if (!move) throw new Error(`no move "${text}"`);
    return candidateFeatures(state, bot, move);
}

function featuresAt(at: string | BladeScenario, text: string): FeatureVector {
    const { state, bot } = bladePosition(at);
    return features(state, bot, text);
}

describe("combat reserve — a sorcery-speed cast before combat that taps out of a held trick (issue #8701, CR 500.1)", () => {
    it("scores the cast precombat below the same cast postcombat", () => {
        expect(
            featuresAt(COMBAT_ANCHOR, "cast Grizzly Bears").policyValue
        ).toBeLessThan(
            featuresAt(COMBAT_HALF, "cast Grizzly Bears").policyValue
        );
    });

    it("prices nothing with no creature to attack with (CR 508.1a)", () => {
        const { state, bot } = bladePosition(COMBAT_ANCHOR);
        const me = state.players.find((p) => p.id === bot)!;
        me.battlefield = me.battlefield.filter(
            (c) => !c.types.includes("Creature")
        );
        expect(
            features(state, bot, "cast Grizzly Bears").terms.combatReserve
        ).toBe(0);
    });
});

describe("land tempo — the enters-tapped land on an idle turn (issue #8701, CR 603.6d)", () => {
    it("ranks the enters-tapped drop above the untapped one when the turn has no use for the mana", () => {
        expect(
            featuresAt(LAND_ANCHOR, "play Shivan Oasis").policyValue
        ).toBeGreaterThan(featuresAt(LAND_ANCHOR, "play Forest").policyValue);
    });

    it("ranks the untapped drop above it when that mana casts a spell this turn", () => {
        expect(
            featuresAt(LAND_HALF, "play Forest").policyValue
        ).toBeGreaterThan(
            featuresAt(LAND_HALF, "play Shivan Oasis").policyValue
        );
    });
});
