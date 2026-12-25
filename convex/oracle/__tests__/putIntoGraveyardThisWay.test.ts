// "Destroy all creatures. [If the gift was promised,] return a creature card
// put into your graveyard this way to the battlefield under your control."
// (CR 400.7j, CR 608.2c).
//
//  1. GOLDEN — Starfall Invocation, a `GOLDEN_FIXTURES` row, whole and `ready`.
//  2. THE CARD — the compiled script, resolved: only what the sweep put into
//     your graveyard is offered, and only behind a promised gift.
//  3. REFUSALS — neighbours the rule must not read (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { applyPendingChoiceSubmit } from "../../gre/pendingChoiceSubmit";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const RETURN =
    "return a creature card put into your graveyard this way to the battlefield under your control.";
const Return = `R${RETURN.slice(1)}`;

const STARFALL = GOLDEN_FIXTURES.find(
    (f) => f.card.name === "Starfall Invocation"
)!;

const probe = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{X}{B}",
            typeLine: "Sorcery",
            oracleText,
        })
    );

describe("a card put into your graveyard this way — golden (CR 400.7j)", () => {
    it("Starfall Invocation compiles whole and ready", () => {
        const out = compileCard(STARFALL.card);
        expect(out.state).toBe("ready");
        if (out.state !== "ready") return;
        expect(sortKeys(out.definition)).toEqual(sortKeys(STARFALL.expected));
    });

    it("a sweep no later sentence reads back binds nothing", () => {
        const out = probe("Destroy all creatures. Draw a card.");
        expect(out.state).toBe("ready");
        expect(JSON.stringify(out)).not.toContain("bindAll");
    });
});

describe("Starfall Invocation resolved", () => {
    const BODY = "test-this-way-body";
    const SPELL = "test-this-way-starfall";
    registerTokenDefinition({
        id: BODY,
        name: "Test Body",
        rarity: "common",
        manaCost: {},
        types: ["Creature"],
        power: 1,
        toughness: 1,
    } as unknown as CardDefinition);

    const cast = (gift: boolean) => {
        const out = compileCard(STARFALL.card);
        if (out.state === "unparsed") throw new Error("unparsed");
        registerTokenDefinition({
            ...out.definition,
            id: SPELL,
            rarity: "rare",
        } as unknown as CardDefinition);
        const body = (id: string, owner: string, zone: string) =>
            makeInstance(BODY, {
                id,
                controllerId: owner,
                ownerId: owner,
                zone: zone as "battlefield",
            });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [body("mine", "p1", "battlefield")],
                    graveyard: [body("old", "p1", "graveyard")],
                }),
                makePlayer("p2", {
                    battlefield: [body("theirs", "p2", "battlefield")],
                    library: [body("drawn", "p2", "library")],
                }),
            ],
        });
        const item = pushSpell(state, SPELL, "p1");
        if (gift) item.kickerPayments = { gift: 1 };
        resolveTopOfStack(state);
        return state;
    };

    it("behind a promised gift, returns one of your creatures the sweep destroyed", () => {
        const state = cast(true);
        expect(state.players[1].hand.map((c) => c.id)).toEqual(["drawn"]);
        const head = projectPublicState(state, 1, "p1").pendingChoices![0];
        expect(head.kind).toBe("choose-graveyard-card");
        expect(head.candidateIds).toEqual(["mine"]);
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["mine"],
        });
        const [p1, p2] = state.players;
        expect(p1.battlefield.map((c) => [c.id, c.controllerId])).toEqual([
            ["mine", "p1"],
        ]);
        expect(p2.battlefield).toEqual([]);
    });

    it("with no gift promised, only sweeps (CR 702.174b)", () => {
        const state = cast(false);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(state.players.map((p) => p.battlefield.length)).toEqual([0, 0]);
        expect(state.players[1].hand).toEqual([]);
    });
});

describe("refusals (fail-closed)", () => {
    it.each([
        ["no destroy before it", Return],
        [
            "a sentence in between",
            `Destroy all creatures. Draw a card. ${Return}`,
        ],
        [
            "two sweeps: this way may name either",
            `Destroy all artifacts. Destroy all creatures. ${Return}`,
        ],
        [
            "a sweep that may not have happened",
            `Gift a card\nIf the gift was promised, destroy all creatures. ${Return}`,
        ],
        [
            'no "under your control"',
            "Destroy all creatures. Return a creature card put into your graveyard this way to the battlefield.",
        ],
        [
            "tapped",
            "Destroy all creatures. Return a creature card put into your graveyard this way to the battlefield tapped under your control.",
        ],
        ["a sweep that exiles", `Exile all creatures. ${Return}`],
        ["one announced target", `Destroy target creature. ${Return}`],
        [
            "any graveyard: a pick over every player's pile",
            "Destroy all creatures. Return a creature card put into a graveyard this way to the battlefield under your control.",
        ],
        [
            "several cards",
            "Destroy all creatures. Return two creature cards put into your graveyard this way to the battlefield under your control.",
        ],
        [
            "another destination",
            "Destroy all creatures. Return a creature card put into your graveyard this way to your hand.",
        ],
        [
            "a card that is no permanent (CR 110.4)",
            "Destroy all creatures. Return an instant card put into your graveyard this way to the battlefield under your control.",
        ],
        ["an optional return", `Destroy all creatures. You may ${RETURN}`],
        [
            "another player's pick",
            "Destroy all creatures. Target player exiles a creature card put into your graveyard this way.",
        ],
    ])("%s", (_label, text) => {
        expect(probe(text).state).toBe("unparsed");
    });
});
