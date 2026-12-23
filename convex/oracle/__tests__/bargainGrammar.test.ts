// CR 702.166 Bargain — the keyword line, "if this spell was bargained" /
// "if it was bargained", "exile it face down" behind a search (CR 406.3), and
// the exiled-card offer and its hand route (CR 608.2g, 400.7). The spell form
// is golden in `GOLDEN_FIXTURES` (Beseech the Mirror); this file holds the
// permanent form's golden and one refusal per neighbour form.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const REMINDER =
    "Bargain (You may sacrifice an artifact, enchantment, or token as you cast this spell.)";

const BESEECH = GOLDEN_FIXTURES.find(
    (f) => f.card.name === "Beseech the Mirror"
)!;

function sorcery(text: string) {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}{B}{B}{B}",
            typeLine: "Sorcery",
            oracleText: text,
            power: undefined,
            toughness: undefined,
        })
    );
}

const SEARCH_FACE_DOWN =
    "Search your library for a card, exile it face down, then shuffle.";
const OFFER =
    "If this spell was bargained, you may cast the exiled card without paying its mana cost if that spell's mana value is 4 or less.";
const TO_HAND =
    "Put the exiled card into your hand if it wasn't cast this way.";

describe("Bargain grammar (CR 702.166)", () => {
    it("compiles Beseech the Mirror to its golden definition", () => {
        const outcome = compileCard(BESEECH.card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(BESEECH.expected)
        );
    });

    it('reads the permanent form "if it was bargained" as the entry\'s payment (CR 702.166b)', () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "90ecd452-333a-43b0-be08-a61f3779b3bd",
                name: "High Fae Negotiator",
                manaCost: "{3}{B}{B}",
                typeLine: "Creature — Faerie Warlock",
                oracleText: `${REMINDER}\nFlying\nWhen this creature enters, if it was bargained, each opponent loses 3 life and you gain 3 life.`,
                power: "3",
                toughness: "5",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        const trigger = outcome.definition.triggerDescriptors?.[0];
        expect(trigger?.condition).toEqual({
            kind: "kicker-paid",
            kickerId: "bargain",
        });
        expect(outcome.definition.kickers).toEqual(BESEECH.expected.kickers);
    });

    it("refuses a bargained gate on a card with no bargain", () => {
        expect(sorcery(`${SEARCH_FACE_DOWN} ${OFFER} ${TO_HAND}`).state).toBe(
            "unparsed"
        );
    });

    it("refuses the offer of an exiled card no search exiled", () => {
        expect(
            sorcery(`${REMINDER}\nDraw a card. ${OFFER} ${TO_HAND}`).state
        ).toBe("unparsed");
    });

    it("refuses the hand route behind no offer", () => {
        expect(
            sorcery(`${REMINDER}\n${SEARCH_FACE_DOWN} ${TO_HAND}`).state
        ).toBe("unparsed");
    });

    it("refuses a face-down exile of an object no search found", () => {
        expect(sorcery("Exile target creature face down.").state).toBe(
            "unparsed"
        );
    });
});
