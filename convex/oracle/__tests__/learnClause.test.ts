// The "Learn" Verb Frame: CR 701.48a's bare keyword action, lowered to
// `learnOps` (convex/cards/abilities/learn.ts) for the resolving controller.
//
//  1. GOLDENS — real corpus cards compiled whole and compared with `sortKeys`
//     equality: the action on a spell after another sentence (Pop Quiz), as an
//     enters trigger's body (Gnarled Professor) and as an activated ability's
//     effect (Overgrown Arch).
//  2. REFUSALS — the neighbours the sentence must NOT read: "learn twice" (a
//     repeated action, another sentence) and Retriever Phoenix's "if you would
//     learn, you may instead …" replacement, which keeps that card unparsed.
//
// No golden fixture: the forms graduate with no smoke skip form to clear. The
// engine half is `convex/gre/__tests__/learn.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";
import { learnOps } from "../../cards/abilities/learn";

const REMINDER =
    "(You may reveal a Lesson card you own from outside the game and put it into your hand, or discard a card to draw a card.)";

/** Pop Quiz's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const POP_QUIZ: OracleCard = {
    oracleId: "dda9ac6c-1ab2-4f77-b499-f03d587163d8",
    name: "Pop Quiz",
    manaCost: "{2}{U}",
    typeLine: "Instant",
    oracleText: `Draw a card.\nLearn. ${REMINDER}`,
    layout: "normal",
};

/** Gnarled Professor's corpus row, verbatim. */
const GNARLED_PROFESSOR: OracleCard = {
    oracleId: "e66083f0-62a9-4ff7-8bb0-3eafc6d2e95d",
    name: "Gnarled Professor",
    manaCost: "{2}{G}{G}",
    typeLine: "Creature — Treefolk Druid",
    oracleText: `Trample\nWhen this creature enters, learn. ${REMINDER}`,
    power: "5",
    toughness: "4",
    layout: "normal",
};

/** Overgrown Arch's corpus row, verbatim. */
const OVERGROWN_ARCH: OracleCard = {
    oracleId: "802f8bcd-9219-48cd-a4c5-d9ea9ef60c9e",
    name: "Overgrown Arch",
    manaCost: "{1}{G}",
    typeLine: "Creature — Plant Wall",
    oracleText: `Defender\n{T}: You gain 1 life.\n{2}, Sacrifice this creature: Learn. ${REMINDER}`,
    power: "0",
    toughness: "4",
    layout: "normal",
};

/** Retriever Phoenix's corpus row, verbatim. */
const RETRIEVER_PHOENIX: OracleCard = {
    oracleId: "279e573d-b7a3-4e62-a708-3ec992d97972",
    name: "Retriever Phoenix",
    manaCost: "{3}{R}",
    typeLine: "Creature — Phoenix",
    oracleText: `Flying, haste\nWhen this creature enters, if you cast it, learn. ${REMINDER}\nAs long as this card is in your graveyard, if you would learn, you may instead return this card to the battlefield.`,
    power: "2",
    toughness: "2",
    layout: "normal",
};

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const refused = (card: OracleCard) => compileCard(card).state === "unparsed";

const sorceryProbe = (oracleText: string) =>
    oracleCard({
        name: "Probe Sorcery",
        manaCost: "{1}{U}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });

describe("'Learn' effect clause — goldens (CR 701.48a)", () => {
    it("Pop Quiz: the bare action on a spell, after a draw", () => {
        expect(sortKeys(compiled(POP_QUIZ))).toEqual(
            sortKeys({
                name: "Pop Quiz",
                types: ["Instant"],
                manaCost: { X: 2, U: 1 },
                oracleText: POP_QUIZ.oracleText,
                effects: [
                    { op: "draw", player: "controller", count: 1 },
                    ...learnOps("$learned1"),
                ],
            })
        );
    });

    it("Gnarled Professor: the action as an enters trigger's body", () => {
        const def = compiled(GNARLED_PROFESSOR);
        expect(def.triggerDescriptors).toHaveLength(1);
        expect(def.triggerDescriptors?.[0]?.effects).toEqual(
            learnOps("$learned1")
        );
    });

    it("Overgrown Arch: the action as an activated ability's effect", () => {
        const def = compiled(OVERGROWN_ARCH);
        expect(def.activatedAbilities).toHaveLength(2);
        expect(def.activatedAbilities?.[1]?.effects).toEqual(
            learnOps("$learned1")
        );
    });
});

describe("'Learn' effect clause — refusals (CR 701.48a)", () => {
    it("refuses 'learn twice' (a repeated action, another sentence)", () => {
        expect(refused(sorceryProbe("Learn twice."))).toBe(true);
    });

    it("keeps Retriever Phoenix unparsed: 'if you would learn' is a replacement, not the action", () => {
        expect(refused(RETRIEVER_PHOENIX)).toBe(true);
    });
});
