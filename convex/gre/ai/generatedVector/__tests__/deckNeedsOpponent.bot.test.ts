// The other seat's Deck Needs (ADR 0192, Amendment VI; issue #3610): the
// `need` family's `opp` side, read from that seat's decklist where the level
// grants it. Its hand is never read — hand and library are one unseen set, an
// unseen copy costs what a library copy costs — and only a search on a
// permanent it controls is counted.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../../../gameProjections";
import type { CardInstanceState, GameState } from "../../../state";
import type { DeckKnowledgeBySeat } from "../../../deckKnowledge";
import { projectedToGameState } from "../../stateAdapter";
import { NEED_MEASURES, countOf, generatedVector } from "..";

type PresetFile = {
    decks: { name: string; main: { count: number; name: string }[] }[];
};

function presetList(file: string, deckName: string): string[] {
    const parsed = JSON.parse(
        readFileSync(
            fileURLToPath(
                new URL(`../../../../../data/${file}`, import.meta.url)
            ),
            "utf8"
        )
    ) as PresetFile;
    const deck = parsed.decks.find((d) => d.name === deckName);
    if (!deck) throw new Error(`no preset deck "${deckName}" in ${file}`);
    const ids: string[] = [];
    for (const entry of deck.main) {
        let cid: string;
        try {
            cid = getCardByName(entry.name).id;
        } catch {
            continue;
        }
        for (let i = 0; i < entry.count; i++) ids.push(cid);
    }
    return ids;
}

const TRON = presetList("modern-preset-decks.json", "Eldrazi Tron");

const id = (name: string): string => getCardByName(name).id;

const card = (
    name: string,
    zone: "hand" | "battlefield" | "graveyard" | "exile" | "library",
    seat: string,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState =>
    makeInstance(id(name), {
        zone,
        controllerId: seat,
        ownerId: seat,
        ...extra,
    });

type TronSeat = {
    hand?: string[];
    battlefield?: CardInstanceState[];
};

/** The Tron position for `seat`: Urza's Power Plant and two Forests in play,
 *  plus `extra`; the other seat holds nothing. */
function tronFor(seat: "p1" | "p2", extra: TronSeat = {}): GameState {
    const board = [
        card("Urza's Power Plant", "battlefield", seat),
        card("Forest", "battlefield", seat),
        card("Forest", "battlefield", seat),
        ...(extra.battlefield ?? []),
    ];
    const hand = (extra.hand ?? []).map((name) => card(name, "hand", seat));
    const holder = makePlayer(seat, { battlefield: board, hand });
    const other = makePlayer(seat === "p1" ? "p2" : "p1");
    return makeState({
        players: seat === "p1" ? [holder, other] : [other, holder],
    });
}

const knows = (...seats: string[]): DeckKnowledgeBySeat =>
    seats.map((playerId) => ({ playerId, cardIds: TRON }));

/** Every `need` measure of `side`, read for p1, by measure name. */
function needSide(
    state: GameState,
    side: "self" | "opp",
    knowledge: DeckKnowledgeBySeat | undefined
): Record<string, number> {
    const vector = generatedVector(state, "p1", undefined, knowledge);
    const out: Record<string, number> = {};
    for (const measure of NEED_MEASURES) {
        out[measure] = countOf(vector, `need.${measure}.${side}`);
    }
    return out;
}

const zeros = (): Record<string, number> =>
    Object.fromEntries(NEED_MEASURES.map((m) => [m, 0]));

describe("the other seat's Deck Needs (issue #3610)", () => {
    it("are read from its decklist: the Urza lands' requirements", () => {
        const opp = needSide(tronFor("p2"), "opp", knows("p1", "p2"));
        expect(opp.requirements).toBe(3);
        expect(opp.distanceMin).toBe(4);
    });

    it("a seat with no list reads zero on every opp measure", () => {
        const state = tronFor("p2", { hand: ["Urza's Tower"] });
        expect(needSide(state, "opp", undefined)).toEqual(zeros());
        // The Bot's own list is not the other seat's.
        expect(needSide(state, "opp", knows("p1"))).toEqual(zeros());
        expect(
            needSide(state, "opp", [{ playerId: "p2", cardIds: [] }])
        ).toEqual(zeros());
    });

    it("its hand is never read: an unseen copy costs what a library copy costs", () => {
        // Read from the other chair, the seat with an empty hand: everything
        // not in play is in the library.
        const selfEmptyHand = needSide(tronFor("p1"), "self", knows("p1"));
        expect(selfEmptyHand.requirements).toBe(3);
        for (const hand of [
            [],
            ["Urza's Tower"],
            ["Urza's Tower", "Urza's Mine"],
            ["Expedition Map", "Karn, the Great Creator"],
        ]) {
            expect(
                needSide(tronFor("p2", { hand }), "opp", knows("p1", "p2"))
            ).toEqual(selfEmptyHand);
        }
    });

    it("only a search on a permanent it controls is counted, never one in its hand", () => {
        // A land tutor spell in its hand: the Bot's own seat would count it.
        const inHand = needSide(
            tronFor("p2", { hand: ["Sylvan Scrying", "Expedition Map"] }),
            "opp",
            knows("p2")
        );
        expect(inHand.searches).toBe(0);
        expect(
            needSide(
                tronFor("p1", { hand: ["Sylvan Scrying"] }),
                "self",
                knows("p1")
            ).searches
        ).toBe(1);
        const inPlay = needSide(
            tronFor("p2", {
                battlefield: [card("Expedition Map", "battlefield", "p2")],
            }),
            "opp",
            knows("p2")
        );
        expect(inPlay.searches).toBe(1);
        expect(inPlay.findsPiece).toBe(1);
    });

    it("its own face-down cards stay in the unseen set", () => {
        const faceDown = tronFor("p2", {
            battlefield: [
                card("Urza's Tower", "battlefield", "p2", { faceDown: true }),
            ],
        });
        expect(needSide(faceDown, "opp", knows("p2"))).toEqual(
            needSide(tronFor("p2"), "opp", knows("p2"))
        );
        // An exiled card only its owner may look at: the observer cannot
        // subtract it either (`unseenRemainder` with the OBSERVER's id). On
        // a list with ONE Tower, subtracting it would leave none.
        const tower = id("Urza's Tower");
        let towers = 0;
        const oneTower = TRON.filter((c) => c !== tower || towers++ === 0);
        const oneTowerKnown: DeckKnowledgeBySeat = [
            { playerId: "p2", cardIds: oneTower },
        ];
        const hiddenExile = tronFor("p2");
        hiddenExile.players[1].exile = [
            card("Urza's Tower", "exile", "p2", { knownTo: ["p2"] }),
        ];
        const unexiled = needSide(tronFor("p2"), "opp", oneTowerKnown);
        expect(unexiled.unreachable).toBe(0);
        expect(needSide(hiddenExile, "opp", oneTowerKnown)).toEqual(unexiled);
    });

    it("are the same on a full-information state and on the Brain's projection, whatever its hand holds", () => {
        const reference = needSide(tronFor("p2"), "opp", knows("p1", "p2"));
        expect(reference.requirements).toBe(3);
        for (const hand of [
            ["Urza's Tower"],
            ["Urza's Mine", "Expedition Map"],
        ]) {
            const full = tronFor("p2", { hand });
            // A real library: the list minus what is in play and in hand.
            const placed = new Map<string, number>();
            for (const c of [
                ...full.players[1].battlefield,
                ...full.players[1].hand,
            ]) {
                const cid = String(c.card.id);
                placed.set(cid, (placed.get(cid) ?? 0) + 1);
            }
            full.players[1].library = [];
            for (const cid of TRON) {
                const n = placed.get(cid) ?? 0;
                if (n > 0) {
                    placed.set(cid, n - 1);
                    continue;
                }
                full.players[1].library.push(
                    makeInstance(cid, {
                        zone: "library",
                        controllerId: "p2",
                        ownerId: "p2",
                    })
                );
            }
            // A hand card the observer was shown is still unseen.
            full.players[1].hand[0].knownTo = ["p1", "p2"];
            expect(needSide(full, "opp", knows("p1", "p2"))).toEqual(reference);
            const brain = projectedToGameState(
                projectPublicState(full, 1, "p1"),
                undefined,
                "p1"
            );
            expect(needSide(brain, "opp", knows("p1", "p2"))).toEqual(
                reference
            );
        }
    });
});
