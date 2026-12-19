// A name chosen while a triggered ability RESOLVES, remembered on the
// ability's source, and read back by the source's linked static (CR 607.2d):
//
//  - `nameCard { recordOnSource: true }` writes the chosen name onto the
//    resolving ability's source permanent (`CardInstanceState.chosenName`);
//  - `nameRestriction: "land-only"` — "choose a land card name" (CR 201.4a):
//    the submit gate refuses a nonland name, and the Bot's shared legality
//    predicate agrees;
//  - a compiled `activated-grant` scoped by `nameChosenBySource` grants its
//    ability to every land that has the source's chosen name (CR 613.1f,
//    CR 709.4a), visible through `projectPublicState`.
import { describe, expect, it } from "vitest";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveTriggerOrder,
} from "../../cards/__tests__/setup.helper";
import { getDefinition } from "../../cards/index";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { getEffectiveActivatedAbilities } from "../activatedAbilities";
import { activationRestrictionViolation } from "../activationRestrictions";
import { validateEffectScript } from "../effects/validate";
import { applyPlayLand } from "../playLand";
import { applyNameCardSubmit, isLegalNamedCard } from "../pendingChoiceSubmit";
import {
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const mountain = getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");

const GRANT_ID = "chosen-name-test-colorless";
const LOCK_TEXT =
    "Activated abilities of sources with the chosen name can't be activated unless they're mana abilities.";

const NAME_SCRIPT: EffectOp[] = [
    {
        op: "nameCard",
        player: "controller",
        prompt: "Choose a land card name.",
        bind: "$named",
        nameRestriction: "land-only",
        recordOnSource: true,
    },
];

/** A land shaped like the issue's consumer: an entry trigger that chooses a
 *  land card name and remembers it, and a linked static granting "{T}: Add
 *  {C}." to every land with that name. */
const NAMING_LAND: CardDefinition = {
    id: "chosen-name-on-source-test-land",
    name: "Chosen Name Test Land",
    rarity: "common",
    types: ["Land"],
    oracleText:
        'When this land enters, choose a land card name.\nLands with the chosen name have "{T}: Add {C}."',
    triggerDescriptors: [
        {
            id: "chosen-name-test-choose",
            oracleText: "When this land enters, choose a land card name.",
            head: { kind: "entered", scope: "self" },
            effects: NAME_SCRIPT,
        },
    ],
    grantTemplates: [
        {
            id: GRANT_ID,
            oracleText: "{T}: Add {C}.",
            cost: { tap: true },
            useStack: false,
            manaProduced: { C: 1 },
        },
    ],
    compiledStaticEffects: [
        {
            kind: "activated-grant",
            abilityId: GRANT_ID,
            filter: { types: "Land", nameChosenBySource: true },
        },
        {
            kind: "activation-restriction",
            id: "chosen-name-test-lock",
            oracleText: LOCK_TEXT,
            exemptManaAbilities: true,
            sourcesNamed: "chosen-name",
        },
    ],
} as CardDefinition;

function permanent(
    id: string,
    defId: string,
    controllerId: "p1" | "p2",
    zone: "hand" | "battlefield" = "battlefield"
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId,
        ownerId: controllerId,
        zone,
        isSummoningSick: false,
    });
}

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [permanent("namer", NAMING_LAND.id, "p1", "hand")],
                battlefield: [
                    permanent("my-forest", forest.id, "p1"),
                    permanent("my-mountain", mountain.id, "p1"),
                ],
            }),
            makePlayer("p2", {
                battlefield: [permanent("their-forest", forest.id, "p2")],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
}

const find = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id);

/** Plays the land and resolves its entry trigger up to the name prompt. */
function playToNamePrompt(): GameState {
    const state = board();
    applyPlayLand(state, state.players[0], "namer");
    processPendingActionTriggers(state);
    resolveTriggerOrder(state);
    resolveTopOfStack(state);
    const head = (state.pendingChoices ?? [])[0];
    expect(head?.kind).toBe("name-card");
    return state;
}

function nameForest(): GameState {
    const state = playToNamePrompt();
    applyNameCardSubmit(state, { playerId: "p1", cardName: "Forest" });
    while (state.stack.length > 0) resolveTopOfStack(state);
    return state;
}

describe("a resolving name choice remembered on its source (CR 607.2d)", () => {
    it("the Effect Script validator accepts the land-only, record-on-source name choice", () => {
        expect(
            validateEffectScript({
                id: "chosen-name-validate",
                name: "Chosen Name Validate",
                effects: NAME_SCRIPT,
            })
        ).toEqual([]);
    });

    it("nameCard { recordOnSource } writes the chosen name onto the source permanent", () => {
        withTemporaryDefinition(NAMING_LAND, () => {
            const state = nameForest();
            expect(find(state, "namer")?.chosenName).toBe("Forest");
        });
    });

    it('"choose a land card name" refuses a nonland name at submit, and the Bot predicate agrees (CR 201.4a)', () => {
        withTemporaryDefinition(NAMING_LAND, () => {
            const state = playToNamePrompt();
            const head = state.pendingChoices![0];
            expect(head.nameRestriction).toBe("land-only");
            expect(isLegalNamedCard(state, head, "Grizzly Bears")).toBe(false);
            expect(isLegalNamedCard(state, head, "Forest")).toBe(true);
            expect(() =>
                applyNameCardSubmit(state, {
                    playerId: "p1",
                    cardName: "Grizzly Bears",
                })
            ).toThrow(/^Choose a land card name$/);
            expect(state.pendingChoices).toHaveLength(1);
            expect(find(state, "namer")?.chosenName).toBeUndefined();
        });
    });
});

describe("lands with the source's chosen name gain an ability (CR 613.1f / 709.4a)", () => {
    it("every land with the chosen name, whoever controls it, gains {T}: Add {C}; others do not", () => {
        withTemporaryDefinition(NAMING_LAND, () => {
            const state = nameForest();
            const granted = (id: string) =>
                (find(state, id)!.grantedActivatedAbilities ?? []).map(
                    (g) => g.abilityId
                );
            expect(granted("my-forest")).toEqual([GRANT_ID]);
            expect(granted("their-forest")).toEqual([GRANT_ID]);
            expect(granted("my-mountain")).toEqual([]);
            expect(granted("namer")).toEqual([]);
        });
    });

    it("the granted {T}: Add {C} stays activatable under the sibling chosen-name lock (CR 605.1a)", () => {
        withTemporaryDefinition(NAMING_LAND, () => {
            const state = nameForest();
            // The lock bites the named lands' non-mana abilities…
            expect(
                activationRestrictionViolation(state, "their-forest", false)
            ).toBe(LOCK_TEXT);
            // …while a mana ability — the granted {C} one included, which
            // every mana-tap path checks with `isManaAbility: true` — stays
            // activatable.
            expect(
                activationRestrictionViolation(state, "their-forest", true)
            ).toBeNull();
            const granted = getEffectiveActivatedAbilities(
                find(state, "their-forest")!
            ).find((a) => a.ability.id === GRANT_ID);
            expect(granted?.grantedSourceCardId).toBe(NAMING_LAND.id);
            expect(granted?.ability.useStack).toBe(false);
        });
    });

    it("grants nothing before a name is chosen", () => {
        withTemporaryDefinition(NAMING_LAND, () => {
            const state = playToNamePrompt();
            expect(
                find(state, "my-forest")!.grantedActivatedAbilities ?? []
            ).toEqual([]);
        });
    });

    it("wire format — the projection carries the grant to the client", () => {
        withTemporaryDefinition(NAMING_LAND, () => {
            const state = nameForest();
            const view = projectPublicState(state, 1, "p2");
            const theirs = view.players
                .find((p) => p.id === "p2")!
                .battlefield.find((c) => c.id === "their-forest")!;
            expect(theirs.grantedActivatedAbilities).toEqual([
                expect.objectContaining({
                    sourceCardId: NAMING_LAND.id,
                    abilityId: GRANT_ID,
                }),
            ]);
            const namer = view.players
                .find((p) => p.id === "p1")!
                .battlefield.find((c) => c.id === "namer")!;
            expect(namer.chosenName).toBe("Forest");
        });
    });
});
