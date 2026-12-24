// Mana in counted amounts, engine half (issue #14032; the compiled shapes are
// pinned by `oracle/__tests__/manaCountedAmounts.test.ts`):
//
//   - `manaAmountSource` beside `manaChoices` — "Choose a color. Add an amount
//     of mana of that color equal to the number of …" (Three Tree City): every
//     option is the unit scaled by the count (CR 608.2h).
//   - `{ characteristic: "source-power" }` — "X mana of any one color, where X
//     is <self>'s power" (Helga): the CURRENT power (CR 613.4).
//   - `subtypeChosenBySource` — "of the chosen type" (CR 607.2d).
//   - `creature-spell-mv4-or-x` — "creature spells with mana value 4 or greater
//     or creature spells with {X} in their mana costs" (CR 106.6).
//   - one {R}/{G} pick per permanent (Muerra), through `forEach`.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import {
    getEffectiveManaChoices,
    getManaTapOptions,
    getProducibleColorsOnBoard,
    hasManaAbility,
} from "../constants";
import {
    addRestrictedManaToPool,
    resolveTopOfStack,
    restrictionAllowsAbility,
    restrictionAllowsSpell,
    spellRestrictionSubject,
    spendableManaForAssist,
    type CardInstanceState,
} from "../state";
import { buildAssistChoice, recordAssistPlayerChoice } from "../assist";

const ANY_COLOR = [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }];
const TREE: CardDefinition = {
    id: "test-14032-tree",
    name: "Counted Tree",
    rarity: "rare",
    oracleText: "",
    manaCost: {},
    types: ["Land"],
    activatedAbilities: [
        {
            id: "tree-1",
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
        {
            id: "tree-2",
            oracleText: "",
            cost: { mana: { X: 2 }, tap: true },
            useStack: false,
            manaChoices: ANY_COLOR,
            manaAmountSource: {
                filter: {
                    types: ["Creature"],
                    subtypeChosenBySource: true,
                    controllerRelation: "you",
                },
            },
        },
    ],
};
const SEER: CardDefinition = {
    id: "test-14032-seer",
    name: "Counted Seer",
    rarity: "rare",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Frog"],
    power: 1,
    toughness: 3,
    activatedAbilities: [
        {
            id: "seer-1",
            oracleText: "",
            cost: { tap: true },
            useStack: false,
            manaChoices: ANY_COLOR,
            manaAmountSource: { characteristic: "source-power" },
            manaRestriction: "creature-spell-mv4-or-x",
        },
    ],
};
const creature = (
    id: string,
    subtypes: string[],
    manaCost: CardDefinition["manaCost"] = { X: 1 }
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    oracleText: "",
    manaCost,
    types: ["Creature"],
    subtypes,
    power: 1,
    toughness: 1,
});
const FROG = creature("test-14032-frog", ["Frog"]);
const RACCOON = creature("test-14032-raccoon", ["Raccoon"]);

function withDefs<T>(defs: CardDefinition[], run: () => T): T {
    const [head, ...rest] = defs;
    return head === undefined
        ? run()
        : withTemporaryDefinition(head, () => withDefs(rest, run));
}
const on = (
    def: CardDefinition,
    id: string,
    extra: Partial<CardInstanceState> = {},
    controllerId = "p1"
) =>
    makeInstance(def.id, {
        id,
        controllerId,
        ownerId: controllerId,
        ...extra,
    });
const boards = (
    mine: CardInstanceState[],
    theirs: CardInstanceState[] = []
) => [
    { playerId: "p1", battlefield: mine },
    { playerId: "p2", battlefield: theirs },
];

describe("a chosen colour scaled by a board count (CR 608.2h)", () => {
    const tree = (chosen?: string) =>
        on(TREE, "tree", chosen ? { chosenSubtypes: [chosen] } : {});

    it("counts the controller's creatures of the chosen type, beside the plain {C}", () =>
        withDefs([TREE, FROG, RACCOON], () => {
            const land = tree("Frog");
            const board = boards(
                [land, on(FROG, "f1"), on(FROG, "f2"), on(RACCOON, "r1")],
                [on(FROG, "f3", {}, "p2")]
            );
            const scaled = [{ W: 2 }, { U: 2 }, { B: 2 }, { R: 2 }, { G: 2 }];
            expect(getManaTapOptions(land, "p1", board)).toEqual([
                { C: 1 },
                ...scaled,
            ]);
            // The other authority on the same list agrees.
            expect(getEffectiveManaChoices(land, "p1", board)).toEqual(scaled);
        }));

    it("counting nothing, or with no chosen type, only the {C} is offered (CR 607.2d)", () =>
        withDefs([TREE, FROG], () => {
            for (const land of [tree("Elf"), tree()]) {
                const board = boards([land, on(FROG, "f1")]);
                expect(getManaTapOptions(land, "p1", board)).toEqual([
                    { C: 1 },
                ]);
                // CR 106.7 — it could produce no colour right now.
                expect([...getProducibleColorsOnBoard(land, board)]).toEqual(
                    []
                );
            }
        }));
});

describe("X mana, where X is the source's power (CR 613.4)", () => {
    it("reads the current power, counters included", () =>
        withDefs([SEER], () => {
            const seer = on(SEER, "seer", { counters: { "+1/+1": 2 } });
            expect(getManaTapOptions(seer, "p1", boards([seer]))).toEqual([
                { W: 3 },
                { U: 3 },
                { B: 3 },
                { R: 3 },
                { G: 3 },
            ]);
        }));

    it("a power of 0 or less adds no mana (CR 107.1b)", () =>
        withDefs([SEER], () => {
            for (const minus of [1, 3]) {
                const seer = on(SEER, "seer", {
                    counters: { "-1/-1": minus },
                });
                const board = boards([seer]);
                expect(getManaTapOptions(seer, "p1", board)).toEqual([]);
                expect(hasManaAbility(seer, undefined, [seer])).toBe(false);
            }
        }));
});

describe("creature-spell-mv4-or-x (CR 106.6)", () => {
    const allows = (def: CardDefinition) =>
        restrictionAllowsSpell(
            "creature-spell-mv4-or-x",
            def.types,
            [],
            spellRestrictionSubject(def)
        );

    it.each<[string, CardDefinition, boolean]>([
        ["mana value 4", creature("a", ["Elf"], { X: 3, G: 1 }), true],
        ["mana value 3", creature("b", ["Elf"], { X: 2, G: 1 }), false],
        ["{X}{G}", creature("c", ["Hydra"], { X: "X", G: 1 }), true],
        [
            "a noncreature spell of mana value 5",
            { ...creature("d", [], { X: 5 }), types: ["Artifact"] },
            false,
        ],
        [
            "a noncreature {X} spell",
            { ...creature("e", [], { X: "X", R: 1 }), types: ["Sorcery"] },
            false,
        ],
    ])("%s", (_label, def, expected) => {
        expect(allows(def)).toBe(expected);
    });

    it("fails closed with no subject, and pays for no ability", () => {
        expect(
            restrictionAllowsSpell("creature-spell-mv4-or-x", ["Creature"])
        ).toBe(false);
        expect(
            restrictionAllowsAbility("creature-spell-mv4-or-x", ["Creature"])
        ).toBe(false);
    });

    // CR 702.132a — the assistant's window is sized by what THEY may spend.
    it("an assisting player may spend it on a creature spell of mana value 4", () => {
        const big: CardDefinition = {
            ...creature("test-14032-assist", ["Giant"], { X: 4, G: 1 }),
            staticAbilities: ["assist"],
        };
        withDefs([big], () => {
            const helper = makePlayer("p2");
            addRestrictedManaToPool(helper, "G", 2, "creature-spell-mv4-or-x");
            const card = on(big, "big", { zone: "hand" });
            const state = makeState({ players: [makePlayer("p1"), helper] });
            const choice = buildAssistChoice(state, "p1", card, { X: 4, G: 1 });
            expect(spendableManaForAssist(helper, choice!.spell)).toBe(2);
            // The window raised for the assistant carries the same subject.
            state.pendingCast = {
                playerId: "p1",
                cardInstanceId: "big",
                manaCost: { X: 4, G: 1 },
                tappedLandIds: [],
                assistChoice: choice!,
            };
            recordAssistPlayerChoice(state, "p1", "p2");
            expect(
                spendableManaForAssist(
                    helper,
                    state.pendingChoices![0]!.assistPayment!
                )
            ).toBe(2);
        });
    });
});

describe("one pick per counted permanent (CR 608.2d)", () => {
    const RITUAL: CardDefinition = {
        id: "test-14032-ritual",
        name: "Counted Ritual",
        rarity: "common",
        oracleText: "Add {R} or {G} for each Raccoon you control.",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects: [
            {
                op: "forEach",
                select: {
                    set: "permanents",
                    zone: "battlefield",
                    controller: "controller",
                    filter: { subtype: "Raccoon" },
                },
                effects: [
                    {
                        op: "optionChoice",
                        prompt: "Add which mana?",
                        modes: (["R", "G"] as const).map((color) => ({
                            id: color,
                            label: color,
                            color,
                            effects: [{ op: "addMana", mana: { [color]: 1 } }],
                        })),
                    },
                ],
            },
        ],
    };

    it("three Raccoons, a mixed answer: {R}{R}{G}", () =>
        withDefs([RITUAL, RACCOON, FROG], () => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            on(RACCOON, "r1"),
                            on(RACCOON, "r2"),
                            on(RACCOON, "r3"),
                            on(FROG, "f1"),
                        ],
                    }),
                    makePlayer("p2", {
                        battlefield: [on(RACCOON, "r4", {}, "p2")],
                    }),
                ],
            });
            pushSpell(state, RITUAL.id, "p1");
            resolveTopOfStack(state);
            for (const pick of ["R", "G", "R"]) {
                expect(state.pendingChoices).toHaveLength(1);
                submitChoice(state, [pick]);
            }
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.players[0].manaPool.R).toBe(2);
            expect(state.players[0].manaPool.G).toBe(1);
        }));
});
