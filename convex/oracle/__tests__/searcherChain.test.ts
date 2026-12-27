// A library search performed by a player other than the controller (CR 701.23a):
// "Its controller may search their library for a basic land card, put it onto
// the battlefield tapped, then shuffle." (`grammar/shared/searcherChain.ts`).
//
//  1. GOLDENS — real Oracle cards compiled whole, one per accepted searcher.
//  2. REFUSALS — the printed neighbours the reader must not read.
//  3. BEHAVIOUR — both modes of Avengers Disassembled through the engine: the
//     land's controller, not the caster, is offered the search.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { applyMayPaySubmit } from "../../gre/pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function card(
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
) {
    return oracleCard({
        name,
        manaCost,
        oracleText,
        typeLine,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(row: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(row);
    if (outcome.state === "unparsed")
        throw new Error(
            `${row.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const spellEffects = (text: string) =>
    compiled(card("Test Spell", "{1}{R}", "Sorcery", text)).effects;

/** The chain a searcher runs, for a basic land. */
function basicLandChain(player: unknown, bind: string, tapped: boolean) {
    return [
        {
            op: "choice",
            kind: "search-library",
            player,
            zone: "library",
            filter: { type: "Land", supertype: "Basic" },
            count: { min: 0, max: 1 },
            prompt: "Search your library for a basic land card.",
            bind,
        },
        {
            op: "moveZone",
            cards: { ref: bind },
            player,
            from: "library",
            to: "battlefield",
            ...(tapped ? { tapped: true } : {}),
        },
        { op: "libraryLook", action: "shuffle", player },
    ];
}

const ITS_CONTROLLER_TAPPED =
    "Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.";
const ITS_CONTROLLER =
    "Its controller may search their library for a basic land card, put it onto the battlefield, then shuffle.";

describe("a search by another player (CR 701.23a) — goldens", () => {
    it("Cleansing Wildfire: the destroyed land's controller may search, tapped", () => {
        const text = `Destroy target land. ${ITS_CONTROLLER_TAPPED}\nDraw a card.`;
        const player = { ref: "$that1.controller" };
        expect(
            sortKeys(
                compiled(card("Cleansing Wildfire", "{1}{R}", "Sorcery", text))
            )
        ).toEqual(
            sortKeys({
                name: "Cleansing Wildfire",
                types: ["Sorcery"],
                manaCost: { X: 1, R: 1 },
                oracleText: text,
                targetRequirement: { type: "Land", count: 1 },
                effects: [
                    { op: "destroy", target: { target: 0 }, bind: "$that1" },
                    {
                        op: "mayPay",
                        player,
                        prompt: "Search your library for a basic land card?",
                        bind: "$may3",
                    },
                    {
                        op: "if",
                        predicate: { binding: "$may3" },
                        then: basicLandChain(player, "$found2", true),
                    },
                    { op: "draw", player: "controller", count: 1 },
                ],
            })
        );
    });

    it("Avengers Disassembled: the search inside a mode of a one-or-both spell", () => {
        const text = `Choose one or both —\n• Avengers Disassembled deals 3 damage to each creature.\n• Destroy target land. ${ITS_CONTROLLER_TAPPED}`;
        const definition = compiled(
            card("Avengers Disassembled", "{1}{R}{R}", "Sorcery", text)
        );
        expect(definition.modeSelection).toEqual({ min: 1, max: 2 });
        expect(definition.modes).toHaveLength(2);
        const land = definition.modes![1]!;
        expect(land.targetRequirement).toEqual({ type: "Land", count: 1 });
        const bind = (land.effects![0] as { bind?: string }).bind;
        const player = { ref: `${bind}.controller` };
        expect(land.effects).toHaveLength(3);
        expect(land.effects![0]).toEqual({
            op: "destroy",
            target: { target: 0 },
            bind,
        });
        expect(land.effects![1]).toMatchObject({ op: "mayPay", player });
        const gated = land.effects![2] as { then: { bind?: string }[] };
        expect(gated.then).toEqual(
            basicLandChain(player, gated.then[0]!.bind!, true)
        );
    });

    it('"That player" / "That land\'s controller" name the same player after a removal', () => {
        const its = spellEffects(
            `Destroy target nonbasic land an opponent controls. ${ITS_CONTROLLER}`
        );
        expect(
            spellEffects(
                `Destroy target nonbasic land an opponent controls. ${ITS_CONTROLLER.replace("Its controller", "That player")}`
            )
        ).toEqual(its);
        expect(
            spellEffects(
                `Destroy target nonbasic land an opponent controls. ${ITS_CONTROLLER.replace("Its controller", "That land's controller")}`
            )
        ).toEqual(its);
    });

    it('"each player searches": one search per player, in APNAP order (CR 101.4)', () => {
        expect(
            spellEffects(
                "Destroy target nonbasic land an opponent controls. Each player searches their library for a basic land card, puts it onto the battlefield, then shuffles."
            )
        ).toEqual([
            { op: "destroy", target: { target: 0 } },
            {
                op: "forEach",
                select: { set: "players" },
                effects: basicLandChain({ ref: "$each" }, "$found1", false),
            },
        ]);
    });

    it('"each player may search": the offer is made to each player', () => {
        const effects = spellEffects(
            "Each player may search their library for a basic land card, reveal it, put it into their hand, then shuffle."
        );
        const each = { ref: "$each" };
        expect(effects).toMatchObject([
            {
                op: "forEach",
                select: { set: "players" },
                effects: [
                    { op: "mayPay", player: each },
                    {
                        op: "if",
                        then: [
                            { op: "choice", player: each },
                            { op: "reveal", player: each },
                            { op: "moveZone", player: each, to: "hand" },
                            { op: "libraryLook", player: each },
                        ],
                    },
                ],
            },
        ]);
    });

    it('"each opponent may search": the one other player (CR 102.2)', () => {
        const effects = spellEffects(
            "Each opponent may search their library for a basic land card, put it onto the battlefield tapped, then shuffle."
        );
        expect(effects).toMatchObject([
            { op: "mayPay", player: "opponent" },
            { op: "if", then: basicLandChain("opponent", "$found1", true) },
        ]);
    });

    it('"target player searches": the announced player acts (CR 115.1)', () => {
        const definition = compiled(
            card(
                "Test Spell",
                "{1}{G}",
                "Sorcery",
                "Target player searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles."
            )
        );
        expect(definition.targetRequirement).toEqual({
            type: "player",
            count: 1,
        });
        expect(definition.effects).toEqual(
            basicLandChain({ target: 0 }, "$found1", true)
        );
    });
});

describe("a search by another player — refusals", () => {
    const refused = (text: string) =>
        expect(
            compileCard(card("Test Spell", "{1}{R}", "Sorcery", text)).state
        ).toBe("unparsed");

    it('"its controller" with nothing acted on before it', () =>
        refused(ITS_CONTROLLER));

    it('"that player" after a removal of anyone\'s permanent', () =>
        refused(
            `Destroy target land. ${ITS_CONTROLLER.replace("Its controller", "That player")}`
        ));

    it("a noun the removal did not announce", () =>
        refused(
            `Destroy target land. ${ITS_CONTROLLER.replace("Its controller", "That creature's controller")}`
        ));

    it("a find put under the caster's control or into the caster's hand", () => {
        refused(
            "Target player searches their library for a basic land card, puts it onto the battlefield under your control, then shuffles."
        );
        refused(
            "Target player searches their library for a basic land card, reveals it, puts it into your hand, then shuffles."
        );
    });

    it("a verb that does not agree with its subject", () => {
        refused(
            "Each player searches their library for a basic land card, put it onto the battlefield, then shuffle."
        );
        refused(
            "Each player may search their library for a basic land card, puts it onto the battlefield, then shuffles."
        );
    });

    it("a find put nowhere", () =>
        refused(
            "Each player searches their library for a basic land card, then shuffles."
        ));

    it("a count read off the sentence before", () =>
        refused(
            "Destroy target land. Its controller may search their library for that many basic land cards, put them onto the battlefield, then shuffle."
        ));
});

describe("Avengers Disassembled with both modes chosen (CR 700.2d, CR 608.2c)", () => {
    const TEXT = `Choose one or both —\n• Avengers Disassembled deals 3 damage to each creature.\n• Destroy target land. ${ITS_CONTROLLER_TAPPED}`;

    /** p1 casts it with both modes at p2's Forest and it resolves up to p2's offer. */
    function resolvedToOffer(run: (state: GameState) => void) {
        const definition = {
            ...compiled(
                card("Avengers Disassembled", "{1}{R}{R}", "Sorcery", TEXT)
            ),
            id: "avengers-disassembled-test",
        } as CardDefinition;
        withTemporaryDefinition(definition, () => {
            const forest = getCardByName("Forest").id;
            const owned = (playerId: string, id: string, defId = forest) =>
                makeInstance(defId, {
                    id,
                    controllerId: playerId,
                    ownerId: playerId,
                });
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        library: [owned("p1", "caster-basic")],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            owned("p2", "land"),
                            owned(
                                "p2",
                                "bear",
                                getCardByName("Grizzly Bears").id
                            ),
                        ],
                        library: [owned("p2", "basic")],
                    }),
                ],
            });
            const item = pushSpell(state, definition.id, "p1", [
                { type: "permanent", id: "land" },
            ]);
            item.chosenModeIds = definition.modes!.map((mode) => mode.id);
            item.modeTargetCounts = [0, 1];
            resolveTopOfStack(state);
            run(state);
        });
    }
    const ids = (cards: readonly { id: string }[]) => cards.map((c) => c.id);

    it("runs both modes and offers the search to the land's controller", () => {
        resolvedToOffer((state) => {
            const p2 = state.players[1]!;
            // CR 704.3 — no state-based action mid-resolution: the creature is
            // still there, with the first mode's damage marked.
            const bear = p2.battlefield.find((c) => c.id === "bear")!;
            expect(bear.damageMarked).toBe(3);
            expect(ids(p2.graveyard)).toEqual(["land"]);
            const offer = projectPublicState(state, 1, "p2")
                .pendingChoices![0]!;
            expect(offer).toMatchObject({ kind: "may-pay", playerId: "p2" });
            expect(() =>
                applyMayPaySubmit(state, { playerId: "p1", accept: true })
            ).toThrow();
            applyMayPaySubmit(state, { playerId: "p2", accept: true });
            submitChoice(state, ["basic"]);
            const basic = p2.battlefield.find((c) => c.id === "basic")!;
            expect(basic.isTapped).toBe(true);
            expect(ids(state.players[0]!.library)).toEqual(["caster-basic"]);
            expect(state.pendingChoices).toBeUndefined();
        });
    });

    it("a declined offer searches nothing", () => {
        resolvedToOffer((state) => {
            applyMayPaySubmit(state, { playerId: "p2", accept: false });
            expect(state.pendingChoices).toBeUndefined();
            expect(ids(state.players[1]!.library)).toEqual(["basic"]);
            expect(state.stack).toHaveLength(0);
        });
    });
});
