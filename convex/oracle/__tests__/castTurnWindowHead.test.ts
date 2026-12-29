// "Whenever <caster> casts a spell during your turn / an opponent's turn /
// their turn" — the turn window on the spell-cast trigger head (issue #15235).
//
//  1. GOLDEN — one real corpus card per accepted form, compiled whole; the
//     forms whose card stays unparsed for another line are pinned on the head.
//  2. REFUSED — the neighbours no corpus card prints.
//  3. ENGINE — the window is read off the active player as the spell is cast
//     (CR 603.2 + 102.1): Voice of Resurgence through the real trigger scan,
//     the "an opponent's turn" and "their turn" windows on both sides.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    CardDefinition,
    GameEvent,
    PermanentView,
    TriggerStateView,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getPlayer, resolveTopOfStack } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(outcome.gaps.map((gap) => gap.reason).join("; "));
    return outcome.definition;
}

function compile(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Cast Watcher",
            manaCost: "{1}{U}",
            typeLine: "Enchantment",
            oracleText,
        })
    );
}

function headOf(oracleText: string): unknown {
    const outcome = compile(oracleText);
    if (outcome.state === "unparsed") return outcome.gaps[0]?.reason;
    return outcome.definition.triggerDescriptors?.[0]?.head;
}

const VOICE_TEXT =
    'Whenever an opponent casts a spell during your turn and when this creature dies, create a green and white Elemental creature token with "This token\'s power and toughness are each equal to the number of creatures you control."';

const VOICE_OF_RESURGENCE: OracleCard = {
    oracleId: "5cbbb3f3-63a4-4983-81ea-8c405b10e63f",
    name: "Voice of Resurgence",
    manaCost: "{G}{W}",
    typeLine: "Creature — Elemental",
    oracleText: VOICE_TEXT,
    power: "2",
    toughness: "2",
    layout: "normal",
};

const CUTTHROAT_LINE =
    "Whenever you cast a spell during an opponent's turn, put a +1/+1 counter on this creature.";

const BRINEBORN_CUTTHROAT: OracleCard = {
    oracleId: "916cb70f-3b06-48ed-972d-75f805aa0892",
    name: "Brineborn Cutthroat",
    manaCost: "{1}{U}",
    typeLine: "Creature — Merfolk Pirate",
    oracleText: `Flash (You may cast this spell any time you could cast an instant.)\n${CUTTHROAT_LINE}`,
    power: "2",
    toughness: "1",
    layout: "normal",
};

const WISENT_TEXT =
    "Whenever an opponent casts a blue spell during your turn, you may create a 4/4 green Elemental creature token.";

const EYES_OF_THE_WISENT: OracleCard = {
    oracleId: "3c59ab03-8744-4148-be06-eb1b0147f2cc",
    name: "Eyes of the Wisent",
    manaCost: "{1}{G}",
    typeLine: "Kindred Enchantment — Elemental",
    oracleText: WISENT_TEXT,
    layout: "normal",
};

const SLEEPLESS_STATIC = "You may cast Spirit spells as though they had flash.";
const SLEEPLESS_LINE =
    "Whenever you cast a creature spell during an opponent's turn, tap up to one target creature.";

const BREATH_OF_THE_SLEEPLESS: OracleCard = {
    oracleId: "eb887067-4466-45da-8387-4444fdc723f8",
    name: "Breath of the Sleepless",
    manaCost: "{3}{U}",
    typeLine: "Enchantment",
    oracleText: `${SLEEPLESS_STATIC}\n${SLEEPLESS_LINE}`,
    layout: "normal",
};

describe("spell-cast turn window — goldens (CR 603.2)", () => {
    it("Voice of Resurgence: an opponent's spell during your turn, beside a death half (CR 603.1b)", () => {
        expect(sortKeys(compiled(VOICE_OF_RESURGENCE))).toEqual(
            sortKeys({
                name: "Voice of Resurgence",
                types: ["Creature"],
                subtypes: ["Elemental"],
                manaCost: { W: 1, G: 1 },
                power: 2,
                toughness: 2,
                oracleText: VOICE_TEXT,
                triggerDescriptors: [
                    {
                        id: "voice-of-resurgence-trigger",
                        oracleText: VOICE_TEXT,
                        head: {
                            kind: "union",
                            heads: [
                                {
                                    kind: "spell-cast",
                                    scope: "opponent",
                                    duringTurnOf: "you",
                                },
                                { kind: "died", scope: "self" },
                            ],
                        },
                        effects: [
                            {
                                op: "createToken",
                                token: {
                                    name: "Elemental",
                                    types: ["Creature"],
                                    subtypes: ["Elemental"],
                                    power: 0,
                                    toughness: 0,
                                    colors: ["G", "W"],
                                    staticEffectKeys: [
                                        "self-pt-equals=%5B%7B%22kind%22%3A%22controlled-permanents%22%2C%22filter%22%3A%7B%22types%22%3A%5B%22Creature%22%5D%2C%22controllerRelation%22%3A%22you%22%7D%7D%2C%22This%20token's%20power%20and%20toughness%20are%20each%20equal%20to%20the%20number%20of%20creatures%20you%20control.%22%5D",
                                    ],
                                },
                                controller: "controller",
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Brineborn Cutthroat: your spell during an opponent's turn", () => {
        expect(sortKeys(compiled(BRINEBORN_CUTTHROAT))).toEqual(
            sortKeys({
                name: "Brineborn Cutthroat",
                types: ["Creature"],
                subtypes: ["Merfolk", "Pirate"],
                manaCost: { X: 1, U: 1 },
                power: 2,
                toughness: 1,
                oracleText: BRINEBORN_CUTTHROAT.oracleText,
                staticAbilities: ["flash"],
                triggerDescriptors: [
                    {
                        id: "brineborn-cutthroat-trigger",
                        oracleText: CUTTHROAT_LINE,
                        head: {
                            kind: "spell-cast",
                            scope: "you",
                            duringTurnOf: "opponent",
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Eyes of the Wisent: the window narrows a colour head", () => {
        expect(sortKeys(compiled(EYES_OF_THE_WISENT))).toEqual(
            sortKeys({
                name: "Eyes of the Wisent",
                types: ["Kindred", "Enchantment"],
                subtypes: ["Elemental"],
                manaCost: { X: 1, G: 1 },
                oracleText: WISENT_TEXT,
                triggerDescriptors: [
                    {
                        id: "eyes-of-the-wisent-trigger",
                        oracleText: WISENT_TEXT,
                        head: {
                            kind: "spell-cast",
                            scope: "opponent",
                            filter: { colors: ["U"] },
                            duringTurnOf: "you",
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Create a 4/4 green Elemental creature token?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    {
                                        op: "createToken",
                                        token: {
                                            name: "Elemental",
                                            types: ["Creature"],
                                            subtypes: ["Elemental"],
                                            power: 4,
                                            toughness: 4,
                                            colors: ["G"],
                                        },
                                        controller: "controller",
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Breath of the Sleepless: the window narrows a type head", () => {
        expect(sortKeys(compiled(BREATH_OF_THE_SLEEPLESS))).toEqual(
            sortKeys({
                name: "Breath of the Sleepless",
                types: ["Enchantment"],
                manaCost: { X: 3, U: 1 },
                oracleText: BREATH_OF_THE_SLEEPLESS.oracleText,
                triggerDescriptors: [
                    {
                        id: "breath-of-the-sleepless-trigger",
                        oracleText: SLEEPLESS_LINE,
                        head: {
                            kind: "spell-cast",
                            scope: "you",
                            filter: { types: ["Creature"] },
                            duringTurnOf: "opponent",
                        },
                        targetRequirement: {
                            type: "Creature",
                            count: { min: 0, max: 1 },
                        },
                        effects: [
                            {
                                op: "tapUntap",
                                action: "tap",
                                target: { target: 0 },
                            },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "cast-permission",
                        grantee: "controller",
                        filter: { subtype: ["Spirit"] },
                        asThoughFlash: true,
                        oracleText: SLEEPLESS_STATIC,
                        id: "controller-spirit-3a02bd16",
                    },
                ],
            })
        );
    });

    // The cards printing these forms stay unparsed for another line (Chakram
    // Retriever's Partner, Gandalf's replacement body, Unstable Glyphbridge's
    // back face), so the head is pinned on the line alone.
    it.each([
        [
            // Chakram Retriever.
            "Whenever you cast a spell during your turn",
            { kind: "spell-cast", scope: "you", duringTurnOf: "you" },
        ],
        [
            // Gandalf of the Secret Fire: the window outside the zone.
            "Whenever you cast an instant or sorcery spell from your hand during an opponent's turn",
            {
                kind: "spell-cast",
                scope: "you",
                filter: { types: ["Instant", "Sorcery"] },
                castFromZone: "hand",
                duringTurnOf: "opponent",
            },
        ],
        [
            // Sandswirl Wanderglyph: the caster's own turn.
            "Whenever an opponent casts a spell during their turn",
            { kind: "spell-cast", scope: "opponent", duringTurnOf: "caster" },
        ],
    ] as const)("%s", (words, head) => {
        expect(headOf(`${words}, draw a card.`)).toEqual(head);
    });
});

describe("spell-cast turn window — refusals stay fail-closed", () => {
    it("control: the same body behind an accepted head compiles", () => {
        expect(
            compile(
                "Whenever you cast a spell during an opponent's turn, draw a card."
            ).state
        ).not.toBe("unparsed");
    });

    it.each([
        // "Their turn" is the caster's: behind "you" it would be "your turn".
        "Whenever you cast a spell during their turn, draw a card.",
        // No corpus card prints these caster / window pairs.
        "Whenever an opponent casts a spell during an opponent's turn, draw a card.",
        "Whenever a player casts a spell during your turn, draw a card.",
        "Whenever a player casts a spell during an opponent's turn, draw a card.",
        // CR 113.6k — the spell cast IS the source.
        "When you cast this spell during your turn, draw a card.",
        // An ordinal counted inside the window is a count this head does not keep.
        "Whenever a player casts their second spell during their turn, draw a card.",
        "Whenever you cast your second spell each turn during your turn, draw a card.",
        // One window only.
        "Whenever you cast a spell during your turn during an opponent's turn, draw a card.",
        // "Each player's turn" names no one player.
        "Whenever you cast a spell during each player's turn, draw a card.",
    ])("refuses %s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });
});

describe("spell-cast turn window — engine (CR 603.2 + 102.1)", () => {
    const cast = (casterId: string): GameEvent => ({
        type: "SPELL_CAST",
        casterId,
        spellInstanceId: "bolt",
        spellCardId: "probe",
        spellTypes: ["Instant"],
        spellSubtypes: [],
        spellColors: ["R"],
    });

    function withVoice<T>(fn: (id: string) => T): T {
        const id = "test-15235-voice-of-resurgence";
        const definition = {
            ...compiled(VOICE_OF_RESURGENCE),
            id,
            rarity: "mythic",
        } as unknown as CardDefinition;
        return withTemporaryDefinition(definition, () => fn(id));
    }

    function voiceBoard(id: string, activePlayerId: string) {
        const voice = makeInstance(id, {
            id: "voice",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [voice] }),
                makePlayer("p2"),
            ],
        });
        state.activePlayerId = activePlayerId;
        return state;
    }

    it("Voice of Resurgence: an opponent's spell on its controller's turn makes the token", () => {
        withVoice((id) => {
            const state = voiceBoard(id, "p1");
            const items = collectTriggers(state, [cast("p2")]);
            expect(items).toHaveLength(1);
            state.stack.push(...items);
            resolveTopOfStack(state);
            const tokens = getPlayer(state, "p1").battlefield.filter(
                (card) => card.id !== "voice"
            );
            expect(tokens).toHaveLength(1);
            expect(tokens[0]!.isToken).toBe(true);
        });
    });

    it("Voice of Resurgence: the same spell on the opponent's own turn does not trigger", () => {
        withVoice((id) => {
            const state = voiceBoard(id, "p2");
            expect(collectTriggers(state, [cast("p2")])).toHaveLength(0);
        });
    });

    it("Voice of Resurgence: its controller's own spell does not trigger", () => {
        withVoice((id) => {
            const state = voiceBoard(id, "p1");
            expect(collectTriggers(state, [cast("p1")])).toHaveLength(0);
        });
    });

    const self = { id: "src", controllerId: "p1" } as PermanentView;
    const turnOf = (activePlayerId: string) =>
        ({ activePlayerId, players: [] }) as unknown as TriggerStateView;

    function ability(line: string) {
        const outcome = compile(line);
        if (outcome.state === "unparsed")
            throw new Error(outcome.gaps.map((gap) => gap.reason).join("; "));
        return resolveCompiledTrigger(
            outcome.definition.triggerDescriptors![0]!
        );
    }

    it("'during an opponent's turn': your spell fires it on an opponent's turn, not on yours", () => {
        const built = ability(
            "Whenever you cast a spell during an opponent's turn, draw a card."
        );
        expect(built.matches(cast("p1"), self, turnOf("p2"))).toBe(true);
        expect(built.matches(cast("p1"), self, turnOf("p1"))).toBe(false);
        // An absent view knows no active player: it fails closed.
        expect(built.matches(cast("p1"), self)).toBe(false);
    });

    it("'during their turn': the opponent's spell fires it on the caster's turn, not on yours", () => {
        const built = ability(
            "Whenever an opponent casts a spell during their turn, draw a card."
        );
        expect(built.matches(cast("p2"), self, turnOf("p2"))).toBe(true);
        expect(built.matches(cast("p2"), self, turnOf("p1"))).toBe(false);
        // The caster's own turn, not any opponent's: a view whose active
        // player is neither the controller nor the caster does not fire it.
        expect(built.matches(cast("p2"), self, turnOf("p3"))).toBe(false);
    });
});
