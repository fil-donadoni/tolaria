// "Search <player>'s graveyard, hand, and library for <any number of|all>
// cards with that name and exile them" (CR 701.23a, CR 701.23b, CR 201.2a):
// the three-zone name search Verb Frame, its two name antecedents — the pick
// of "Choose a card name." (CR 201.4) and the card an untargeted "exile a card
// from an opponent's graveyard" just exiled (CR 115.1) — and its folded tails
// ("Then that player shuffles.", "That player shuffles, then draws a card for
// each card exiled from their hand this way."). Goldens, refusals, the
// two positions, and the compiled scripts resolved through the engine.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { getDefinition, withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { lightningBolt } from "../../cards/sets/lea/index.cards";
import { projectPublicState } from "../../gameProjections";
import { applyNameCardSubmit } from "../../gre/pendingChoiceSubmit";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { ANY_NUMBER } from "../grammar/shared/verbFrames";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

/** Deadly Cover-Up's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const DEADLY_COVER_UP: OracleCard = {
    oracleId: "04e2afbe-0c08-42bc-93e6-662066a958bf",
    name: "Deadly Cover-Up",
    manaCost: "{3}{B}{B}",
    typeLine: "Sorcery",
    oracleText:
        "As an additional cost to cast this spell, you may collect evidence 6.\nDestroy all creatures. If evidence was collected, exile a card from an opponent's graveyard. Then search its owner's graveyard, hand, and library for any number of cards with that name and exile them. That player shuffles, then draws a card for each card exiled from their hand this way.",
    layout: "normal",
};

/** Memoricide's corpus row, verbatim. */
const MEMORICIDE: OracleCard = {
    oracleId: "deeb942b-cf50-43f7-90a9-bdce4e42123a",
    name: "Memoricide",
    manaCost: "{3}{B}",
    typeLine: "Sorcery",
    oracleText:
        "Choose a nonland card name. Search target player's graveyard, hand, and library for any number of cards with that name and exile them. Then that player shuffles.",
    layout: "normal",
};

/** Cranial Extraction's corpus row, verbatim. */
const CRANIAL_EXTRACTION: OracleCard = {
    oracleId: "33528049-6ef7-4ace-89e1-b83993492193",
    name: "Cranial Extraction",
    manaCost: "{3}{B}",
    typeLine: "Sorcery — Arcane",
    oracleText:
        "Choose a nonland card name. Search target player's graveyard, hand, and library for all cards with that name and exile them. Then that player shuffles.",
    layout: "normal",
};

const ANY = { min: 0, max: ANY_NUMBER };
const SEARCH_THAT_NAME =
    "graveyard, hand, and library for any number of cards with that name and exile them.";
const DRAW_TAIL =
    "That player shuffles, then draws a card for each card exiled from their hand this way.";

function sorcery(oracleText: string): OracleCard {
    return oracleCard({
        name: "Echo Probe",
        manaCost: "{3}{B}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

/** The three picks and three moves of one search, by binding names. */
function threeZoneSearch(
    player: unknown,
    name: string,
    binds: { graveyard: string | null; hand: string; library: string }
) {
    const filter = { name: { ref: name } };
    return [
        ...(binds.graveyard === null
            ? []
            : [
                  {
                      op: "choice",
                      kind: "choose-graveyard-card",
                      player: "controller",
                      zone: "graveyard",
                      zoneOwnerId: player,
                      filter,
                      count: ANY,
                      prompt: "Exile any number of cards with that name from the graveyard.",
                      bind: binds.graveyard,
                  },
              ]),
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zone: "hand",
            zoneOwnerId: player,
            filter,
            count: ANY,
            prompt: "Exile any number of cards with that name from the hand.",
            bind: binds.hand,
        },
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            zoneOwnerId: player,
            filter,
            count: ANY,
            prompt: "Exile any number of cards with that name from the library.",
            bind: binds.library,
        },
        binds.graveyard === null
            ? {
                  op: "moveZone",
                  player,
                  fromZones: ["graveyard"],
                  filter,
                  to: "exile",
              }
            : {
                  op: "moveZone",
                  cards: { ref: binds.graveyard },
                  player,
                  from: "graveyard",
                  to: "exile",
              },
        {
            op: "moveZone",
            cards: { ref: binds.hand },
            player,
            from: "hand",
            to: "exile",
        },
        {
            op: "moveZone",
            cards: { ref: binds.library },
            player,
            from: "library",
            to: "exile",
        },
    ];
}

describe("three-zone search for cards with a name — goldens (CR 701.23a)", () => {
    it("Deadly Cover-Up: the exiled card names the search, all behind the evidence gate", () => {
        const definition = compiled(DEADLY_COVER_UP);
        expect(sortKeys(definition.effects)).toEqual(
            sortKeys([
                {
                    op: "forEach",
                    select: {
                        set: "permanents",
                        zone: "battlefield",
                        filter: { type: "Creature" },
                    },
                    effects: [{ op: "destroy", target: { ref: "$each" } }],
                },
                {
                    op: "if",
                    predicate: {
                        left: { additionalCostPaid: "collect-evidence" },
                        op: "ge",
                        right: 1,
                    },
                    then: [
                        {
                            op: "choice",
                            kind: "choose-graveyard-card",
                            player: "controller",
                            zone: "graveyard",
                            zoneOwnerId: "opponent",
                            count: 1,
                            prompt: "Exile a card from an opponent's graveyard.",
                            bind: "$picked1",
                        },
                        {
                            op: "moveZone",
                            cards: { ref: "$picked1" },
                            player: "opponent",
                            from: "graveyard",
                            to: "exile",
                        },
                        ...threeZoneSearch("opponent", "$picked1", {
                            graveyard: "$fromGraveyard2",
                            hand: "$fromHand3",
                            library: "$fromLibrary4",
                        }),
                        {
                            op: "libraryLook",
                            action: "shuffle",
                            player: "opponent",
                        },
                        {
                            op: "draw",
                            player: "opponent",
                            count: { setSize: { of: { ref: "$fromHand3" } } },
                        },
                    ],
                },
            ])
        );
        expect(definition.kickers).toEqual([
            {
                id: "collect-evidence",
                description: "Collect evidence 6",
                keyword: "collect-evidence",
                collectEvidence: 6,
            },
        ]);
        expect(definition.targetRequirement).toBeUndefined();
    });

    it("Memoricide: the chosen name, a target player, any number in each zone", () => {
        const definition = compiled(MEMORICIDE);
        expect(definition.targetRequirement).toEqual({
            type: "player",
            count: 1,
        });
        expect(sortKeys(definition.effects)).toEqual(
            sortKeys([
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: "Choose a nonland card name.",
                    bind: "$named",
                    nameRestriction: "no-land",
                },
                ...threeZoneSearch({ target: 0 }, "$named", {
                    graveyard: "$fromGraveyard1",
                    hand: "$fromHand2",
                    library: "$fromLibrary3",
                }),
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ])
        );
    });

    it('Cranial Extraction: "all" sweeps the graveyard, the hidden zones stay picks (CR 701.23b)', () => {
        const definition = compiled(CRANIAL_EXTRACTION);
        expect(sortKeys(definition.effects)).toEqual(
            sortKeys([
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: "Choose a nonland card name.",
                    bind: "$named",
                    nameRestriction: "no-land",
                },
                ...threeZoneSearch({ target: 0 }, "$named", {
                    graveyard: null,
                    hand: "$fromHand1",
                    library: "$fromLibrary2",
                }),
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ])
        );
    });
});

describe("three-zone search — the shared piece behind two positions", () => {
    it("reads the same search in a triggered ability's effect", () => {
        const definition = compiled(
            oracleCard({
                name: "Echo Probe",
                typeLine: "Creature — Horror",
                oracleText: `When this creature enters, choose a card name. Search target opponent's ${SEARCH_THAT_NAME} Then that player shuffles.`,
            })
        );
        const trigger = definition.triggerDescriptors?.[0];
        expect(trigger?.targetRequirement).toEqual({
            type: "player",
            count: 1,
            controller: "opponent",
        });
        expect(sortKeys(trigger?.effects)).toEqual(
            sortKeys([
                {
                    op: "nameCard",
                    player: "controller",
                    prompt: "Choose a card name.",
                    bind: "$named",
                },
                ...threeZoneSearch({ target: 0 }, "$named", {
                    graveyard: "$fromGraveyard1",
                    hand: "$fromHand2",
                    library: "$fromLibrary3",
                }),
                {
                    op: "libraryLook",
                    action: "shuffle",
                    player: { target: 0 },
                },
            ])
        );
    });
});

describe("three-zone search — fail-closed neighbours", () => {
    const refused = (text: string) =>
        expect(compileCard(sorcery(text)).state).toBe("unparsed");

    it('refuses "up to four" — one count shared by three zones', () =>
        refused(
            "Choose a card name. Search target opponent's graveyard, hand, and library for up to four cards with that name and exile them. Then that player shuffles."
        ));
    it('refuses "the same name as that <object>" — a target\'s name', () =>
        refused(
            "Exile target artifact. Search its controller's graveyard, hand, and library for all cards with the same name as that artifact and exile them. Then that player shuffles."
        ));
    it('refuses "with that name" behind no "Choose a card name."', () =>
        refused(`Search target player's ${SEARCH_THAT_NAME}`));
    it('refuses "its owner\'s" behind no exiled card', () =>
        refused(`Choose a card name. Search its owner's ${SEARCH_THAT_NAME}`));
    it('refuses "that player\'s" zones — no announced player', () =>
        refused(
            `Choose a card name. Search that player's ${SEARCH_THAT_NAME}`
        ));
    it("refuses the draw tail behind no three-zone search", () =>
        refused(`Draw a card. ${DRAW_TAIL}`));
    it("refuses two cards from an opponent's graveyard — one card is picked", () =>
        refused("Exile two cards from an opponent's graveyard."));
    it("refuses a card from an opponent's graveyard put anywhere but exile", () =>
        refused(
            "Put a card from an opponent's graveyard onto the battlefield under your control."
        ));
});

describe("three-zone search — the compiled script resolved (CR 701.23a, CR 121.1)", () => {
    const ID = "test-14310-search-zones-for-name";
    const bolt = () => lightningBolt().id;
    const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

    function opponentZones(
        emptyGraveyard = false
    ): ReturnType<typeof makePlayer> {
        const card = (cardId: string, id: string, zone: string) =>
            makeInstance(cardId, {
                id,
                controllerId: "p2",
                ownerId: "p2",
                zone: zone as "graveyard",
            });
        return makePlayer("p2", {
            graveyard: emptyGraveyard
                ? []
                : [
                      card(bolt(), "g-bolt-1", "graveyard"),
                      card(BEARS, "g-bears", "graveyard"),
                      card(bolt(), "g-bolt-2", "graveyard"),
                  ],
            hand: [
                card(bolt(), "h-bolt", "hand"),
                card(BEARS, "h-bears", "hand"),
            ],
            library: [
                card(bolt(), "l-bolt", "library"),
                card(BEARS, "l-bears", "library"),
                card(BEARS, "l-bears-2", "library"),
            ],
        });
    }

    function cast(
        oracleText: string,
        targets: Parameters<typeof pushSpell>[3],
        act: (state: GameState) => void,
        emptyGraveyard = false
    ): GameState {
        const definition = {
            ...compiled(sorcery(oracleText)),
            id: ID,
            rarity: "rare",
        } as unknown as CardDefinition;
        expect(getDefinition(BEARS)?.name).toBe("Grizzly Bears");
        return withTemporaryDefinition(definition, () => {
            const state = makeState({
                players: [makePlayer("p1"), opponentZones(emptyGraveyard)],
            });
            pushSpell(state, ID, "p1", targets);
            resolveTopOfStack(state);
            act(state);
            return state;
        });
    }

    const ids = (cards: readonly { id: string }[]) =>
        cards.map((c) => c.id).sort();

    it("exiles the picked card, then its namesakes from the owner's three zones; draws per hand card", () => {
        const state = cast(
            `Exile a card from an opponent's graveyard. Then search its owner's ${SEARCH_THAT_NAME} ${DRAW_TAIL}`,
            [],
            (s) => {
                submitChoice(s, ["g-bolt-1"]);
                submitChoice(s, ["g-bolt-2"]);
                submitChoice(s, ["h-bolt"]);
                submitChoice(s, ["l-bolt"]);
            }
        );
        expect(state.pendingChoices ?? []).toEqual([]);
        const p2 = state.players[1]!;
        expect(ids(p2.exile)).toEqual(
            ["g-bolt-1", "g-bolt-2", "h-bolt", "l-bolt"].sort()
        );
        expect(ids(p2.graveyard)).toEqual(["g-bears"]);
        // One card exiled from the hand → one card drawn after the shuffle.
        expect(p2.hand).toHaveLength(2);
        expect(p2.hand.map((c) => c.id)).toContain("h-bears");
        expect(p2.library).toHaveLength(1);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[1]!.exile.length).toBe(4);
        expect(projected.players[1]!.library.count).toBe(1);
    });

    it("refuses a namesake pick of another name (the filter reads the exiled card)", () => {
        const state = cast(
            `Exile a card from an opponent's graveyard. Then search its owner's ${SEARCH_THAT_NAME}`,
            [],
            (s) => {
                submitChoice(s, ["g-bears"]);
                // Bolt is not the exiled card's name: the pick is not taken.
                try {
                    submitChoice(s, ["g-bolt-1"]);
                } catch {
                    // a rejected pick may raise; either way nothing moves
                }
            }
        );
        const p2 = state.players[1]!;
        expect(p2.exile.map((c) => c.id)).toEqual(["g-bears"]);
        expect(ids(p2.graveyard)).toEqual(["g-bolt-1", "g-bolt-2"]);
    });

    it("an empty opponent graveyard names nothing: no namesake leaves, nothing is drawn", () => {
        const state = cast(
            `Exile a card from an opponent's graveyard. Then search its owner's ${SEARCH_THAT_NAME} ${DRAW_TAIL}`,
            [],
            (s) => {
                // Each pick is offered the opponent's Lightning Bolt: no card
                // was exiled, so no card has "that name" (CR 201.2a) and the
                // pick is refused, leaving only the empty answer.
                for (let i = 0; i < 6 && (s.pendingChoices ?? []).length; i++) {
                    const head = s.pendingChoices![0]!;
                    const offer =
                        head.zone === "hand"
                            ? ["h-bolt"]
                            : head.zone === "library"
                              ? ["l-bolt"]
                              : [];
                    try {
                        submitChoice(s, offer);
                    } catch {
                        // a refused pick may raise
                    }
                    if (s.pendingChoices?.[0] === head) submitChoice(s, []);
                }
            },
            true
        );
        const p2 = state.players[1]!;
        expect(p2.exile).toEqual([]);
        expect(ids(p2.hand)).toEqual(["h-bears", "h-bolt"]);
        expect(p2.library).toHaveLength(3);
    });

    it("all: the chosen name's graveyard copies go without a pick; hand and library are picked", () => {
        const state = cast(
            `Choose a card name. Search target player's graveyard, hand, and library for all cards with that name and exile them. Then that player shuffles.`,
            [{ type: "player", id: "p2" }],
            (s) => {
                applyNameCardSubmit(s, {
                    playerId: "p1",
                    cardName: "Lightning Bolt",
                });
                submitChoice(s, ["h-bolt"]);
                submitChoice(s, []);
            }
        );
        expect(state.pendingChoices ?? []).toEqual([]);
        const p2 = state.players[1]!;
        expect(ids(p2.exile)).toEqual(
            ["g-bolt-1", "g-bolt-2", "h-bolt"].sort()
        );
        expect(ids(p2.graveyard)).toEqual(["g-bears"]);
        expect(ids(p2.hand)).toEqual(["h-bears"]);
        expect(p2.library).toHaveLength(3);
    });
});
