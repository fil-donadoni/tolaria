// Web-slinging (CR 702.188a, issue #14347): "You may cast this spell by paying
// [cost] and returning a tapped creature you control to its owner's hand
// rather than paying its mana cost." An alternative cost (CR 118.9) with a mana
// leg and a return leg whose filter reads the TAPPED state. A synthetic probe —
// the shape the "Web-slinging [cost]" grammar line lowers to — keeps the test
// independent of the compiled catalogue.
import { describe, it, expect } from "vitest";
import {
    affordableAlternativeCosts,
    buildAlternativeCostChoice,
} from "../alternativeCost";
import { applySacrificeSelection } from "../sacrificeChoice";
import { getLegalActions } from "../rules";
import { checkSpellTargetFilters, lowerSpellFilters } from "../targetFilters";
import type { StackItem } from "../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type {
    AlternativeCost,
    CardDefinition,
    TargetRequirement,
} from "../../cards/types";

const BEARS = getCardByName("Grizzly Bears").id;
const ISLAND = getCardByName("Island").id;

const WEB_SLINGING: AlternativeCost = {
    id: "web-slinging",
    description: "Web-slinging {U}",
    mana: { U: 1 },
    permanent: {
        action: "return",
        filter: { types: "Creature", tapped: true },
        count: 1,
    },
};
const PROBE_ID = "test:web-slinging-probe";
const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Web-slinging Probe",
    manaCost: { X: 2, U: 1 },
    types: ["Instant"],
    alternativeCosts: [WEB_SLINGING],
    effects: [{ op: "draw", player: "controller", count: 1 }],
};
registerTokenDefinition(probe);

/** p1 holds the probe with exactly {U} floating. `mine` / `theirs` are the
 *  permanents each side controls. */
function board(
    mine: { def: string; id: string; tapped: boolean; owner?: string }[],
    theirs: { def: string; id: string; tapped: boolean }[] = []
) {
    const probeCard = makeInstance(PROBE_ID, {
        id: "probe",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [probeCard],
                battlefield: mine.map((c) =>
                    makeInstance(c.def, {
                        id: c.id,
                        controllerId: "p1",
                        ownerId: c.owner ?? "p1",
                        isTapped: c.tapped,
                    })
                ),
            }),
            makePlayer("p2", {
                battlefield: theirs.map((c) =>
                    makeInstance(c.def, {
                        id: c.id,
                        controllerId: "p2",
                        ownerId: "p2",
                        isTapped: c.tapped,
                    })
                ),
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    state.players[0].manaPool.U = 1;
    return { state, probeCard };
}

function offered({ state, probeCard }: ReturnType<typeof board>) {
    const ids = affordableAlternativeCosts(
        state,
        state.players[0],
        probeCard
    ).map((a) => a.id);
    const castable = getLegalActions(
        state,
        state.players[0],
        probeCard
    ).includes("cast");
    return { ids, castable };
}

describe("Web-slinging — the return leg needs a tapped creature you control (CR 702.188a)", () => {
    it("a tapped creature you control opens the cost", () => {
        const b = board([{ def: BEARS, id: "bears", tapped: true }]);
        expect(offered(b)).toEqual({ ids: ["web-slinging"], castable: true });
    });

    it.each([
        ["an untapped creature", [{ def: BEARS, id: "x", tapped: false }], []],
        ["a tapped land", [{ def: ISLAND, id: "x", tapped: true }], []],
        [
            "an opponent's tapped creature",
            [],
            [{ def: BEARS, id: "x", tapped: true }],
        ],
    ])("%s does not", (_label, mine, theirs) => {
        expect(offered(board(mine, theirs))).toEqual({
            ids: [],
            castable: false,
        });
    });

    it("returns the creature to its OWNER's hand (CR 400.3)", () => {
        const { state } = board([
            { def: BEARS, id: "stolen", tapped: true, owner: "p2" },
            { def: BEARS, id: "untapped", tapped: false },
        ]);
        const choice = buildAlternativeCostChoice(
            state,
            "p1",
            WEB_SLINGING,
            "probe"
        );
        // One legal candidate — the untapped creature is never one.
        if (!choice) throw new Error("web-slinging owes a permanent choice");
        choice.picked = ["stolen"];
        applySacrificeSelection(state, choice);
        expect(state.players[1].hand.map((c) => c.id)).toEqual(["stolen"]);
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "untapped",
        ]);
    });
});

describe("a card-type narrowing applies to the SPELL half of a spell-or-ability target (CR 115.1)", () => {
    const { state } = board([]);
    const ctx = {
        state,
        sourceColors: [],
        sourceTypes: [],
        sourceSubtypes: [],
        chooserId: "p1",
        activePlayerId: "p1",
    };
    const item = (over: Partial<StackItem>): StackItem => ({
        ...makeInstance(BEARS, {
            id: "s",
            controllerId: "p2",
            ownerId: "p2",
            zone: "stack",
        }),
        castById: "p2",
        ...over,
    });
    const legal = (
        spellStackKind: TargetRequirement["spellStackKind"],
        candidate: StackItem
    ) =>
        checkSpellTargetFilters(
            ctx,
            candidate,
            lowerSpellFilters(
                {
                    type: "spell",
                    count: 1,
                    spellStackKind,
                    spellTypeFilter: ["Instant", "Sorcery"],
                },
                undefined
            )
        ) === null;

    const instant = item({ types: ["Instant"] });
    const creature = item({ types: ["Creature"] });
    // A creature's ability: its stack item carries the creature's types.
    const triggered = item({ triggeredAbilityId: "t" });
    const activated = item({ abilityId: "a" });

    it("instant spell, sorcery spell, or triggered ability", () => {
        const kind = "spell-or-triggered-ability";
        expect(legal(kind, instant)).toBe(true);
        expect(legal(kind, item({ types: ["Sorcery"] }))).toBe(true);
        expect(legal(kind, triggered)).toBe(true);
        expect(legal(kind, creature)).toBe(false);
        expect(legal(kind, activated)).toBe(false);
    });

    it("with activated abilities too, and with spells only", () => {
        expect(legal("any", activated)).toBe(true);
        expect(legal("any", creature)).toBe(false);
        expect(legal(undefined, triggered)).toBe(false);
        expect(legal(undefined, instant)).toBe(true);
    });
});
