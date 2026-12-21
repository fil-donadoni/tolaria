// CR 602.1a — an activation cost is everything before the colon, and players
// name one of several abilities on a card by it ("Frog, discard a card").
// An activation label that names the card alone reads every ability of a
// card with several the same; `describeMove` names the ability by its printed
// cost, numbering two abilities of one card that print the same cost.
import { describe, expect, it } from "vitest";
import { getCardByName, withTemporaryDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { readerMoveLabel } from "../ai/verdicts/readerLabel";
import { describeMove } from "../describeMove";
import type { Move } from "../moves";
import type { GameState } from "../state";

const id = (name: string) => getCardByName(name).id;

function activation(
    cardInstanceId: string,
    abilityId: string,
    extra: Partial<Extract<Move, { kind: "activate-ability" }>> = {}
): Move {
    return {
        kind: "activate-ability",
        cardInstanceId,
        abilityId,
        targets: [],
        confirmTargets: false,
        tapPlan: [],
        ...extra,
    };
}

function frogBoard(): GameState {
    const frog = makeInstance(id("Psychic Frog"), { id: "frog" });
    const bolt = makeInstance(id("Lightning Bolt"), {
        id: "bolt",
        zone: "hand",
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [frog], hand: [bolt] }),
            makePlayer("p2"),
        ],
    });
}

describe("describeMove names an activated ability by its printed cost (CR 602.1a)", () => {
    it("Psychic Frog's two abilities each name their cost, cost picks after", () => {
        const state = frogBoard();
        expect(
            describeMove(
                activation("frog", "psychic-frog-discard-pump", {
                    costPicks: { discardIds: ["bolt"] },
                }),
                state
            )
        ).toBe(
            "activate Psychic Frog (Discard a card) (discarding Lightning Bolt)"
        );
        expect(
            describeMove(activation("frog", "psychic-frog-exile-flying"), state)
        ).toBe("activate Psychic Frog (Exile three cards from your graveyard)");
    });

    it("a card with one activated ability reads as before", () => {
        const seer = makeInstance(id("Viscera Seer"), { id: "seer" });
        const bears = makeInstance(id("Grizzly Bears"), { id: "bears" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [seer, bears] }),
                makePlayer("p2"),
            ],
        });
        const ability = getCardByName("Viscera Seer").activatedAbilities![0];
        expect(
            describeMove(
                activation("seer", ability.id, {
                    costPicks: { sacrificeIds: ["bears"] },
                }),
                state
            )
        ).toBe("activate Viscera Seer (sacrificing Grizzly Bears)");
    });

    it("two abilities printing the same cost are numbered in printed order; a distinct cost is not", () => {
        const fortress = makeInstance(id("Snow Fortress"), { id: "fortress" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [fortress] }),
                makePlayer("p2"),
            ],
        });
        const label = (abilityId: string) =>
            describeMove(activation("fortress", abilityId), state);
        expect(label("snow-fortress-pump-power")).toBe(
            "activate Snow Fortress ({1}) (1)"
        );
        expect(label("snow-fortress-pump-toughness")).toBe(
            "activate Snow Fortress ({1}) (2)"
        );
        expect(label("snow-fortress-ping")).toBe(
            "activate Snow Fortress ({3})"
        );
    });

    it("a keyword ability with no colon is its own name, reminder text set aside", () => {
        const jitte = makeInstance(id("Umezawa's Jitte"), { id: "jitte" });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [jitte] }),
                makePlayer("p2"),
            ],
        });
        expect(
            describeMove(activation("jitte", "umezawas-jitte-equip"), state)
        ).toBe("activate Umezawa's Jitte (Equip {2})");
        const fanatic = makeInstance(id("Fanatic of Rhonas"), {
            id: "fanatic",
            zone: "graveyard",
        });
        const yard = makeState({
            players: [
                makePlayer("p1", { graveyard: [fanatic] }),
                makePlayer("p2"),
            ],
        });
        expect(describeMove(activation("fanatic", "eternalize"), yard)).toBe(
            "activate Fanatic of Rhonas (Eternalize {2}{G}{G})"
        );
    });

    it("an ability with no printed text reads its id in words", () => {
        const def = getCardByName("Snow Fortress");
        const textless = {
            ...def,
            activatedAbilities: def.activatedAbilities!.map((a) =>
                a.id === "snow-fortress-ping" ? { ...a, oracleText: "" } : a
            ),
        };
        withTemporaryDefinition(textless, () => {
            const fortress = makeInstance(def.id, { id: "fortress" });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [fortress] }),
                    makePlayer("p2"),
                ],
            });
            expect(
                describeMove(
                    activation("fortress", "snow-fortress-ping"),
                    state
                )
            ).toBe("activate Snow Fortress (snow fortress ping)");
        });
    });

    it("a loyalty ability keeps its signed loyalty cost", () => {
        const oko = makeInstance(id("Oko, Thief of Crowns"), {
            id: "oko",
            counters: { loyalty: 4 },
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [oko] }),
                makePlayer("p2"),
            ],
        });
        const first = getCardByName("Oko, Thief of Crowns")
            .activatedAbilities![0];
        expect(describeMove(activation("oko", first.id), state)).toBe(
            "activate Oko, Thief of Crowns +2"
        );
    });

    it("the Judge's reader label names the same ability", () => {
        const state = frogBoard();
        expect(
            readerMoveLabel(
                activation("frog", "psychic-frog-exile-flying"),
                state
            )
        ).toBe("activate Psychic Frog (Exile three cards from your graveyard)");
    });
});
