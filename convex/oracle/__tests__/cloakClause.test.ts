// The "Cloak the top card of your library" Verb Frame (issue #11962): CR
// 701.58a's keyword action on the controller's own top card, lowered to the
// `cloak` Op; and the "attach this Equipment to it" frame that reads the
// cloaked permanent back (CR 701.3a) through the cloak's `bind`.
//
//  1. GOLDEN — Cryptic Coat compiled whole and compared with `sortKeys`
//     equality: the cloak-then-attach enters trigger, and "Equipped creature
//     gets +1/+0 and can't be blocked" (CR 509.1b, the equipped-host frame).
//     Its `GOLDEN_FIXTURES` row (`fixtures.ts`) clears the attach-to-a-script-
//     named-object smoke form.
//  2. LOWERING — a cloak nothing reads back carries no binding.
//  3. REFUSALS — the neighbours the frames must NOT read.
//
// The engine half is `convex/gre/__tests__/cloak.test.ts`; the Op's own test
// is `convex/gre/__tests__/cloakOp.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const REMINDER =
    "(To cloak a card, put it onto the battlefield face down as a 2/2 creature with ward {2}. Turn it face up any time for its mana cost if it's a creature card.)";

const ENTERS_LINE = `When this Equipment enters, cloak the top card of your library, then attach this Equipment to it. ${REMINDER}`;

/** Cryptic Coat's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const CRYPTIC_COAT: OracleCard = {
    oracleId: "73b8adea-1786-44fc-b190-bf240b07f5b6",
    name: "Cryptic Coat",
    manaCost: "{2}{U}",
    typeLine: "Artifact — Equipment",
    oracleText: `${ENTERS_LINE}\nEquipped creature gets +1/+0 and can't be blocked.\n{1}{U}: Return this Equipment to its owner's hand.`,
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

const probe = (typeLine: string, oracleText: string) =>
    oracleCard({
        name: "Probe",
        manaCost: "{2}{U}",
        typeLine,
        oracleText,
        ...(typeLine.startsWith("Creature")
            ? {}
            : { power: undefined, toughness: undefined }),
    });
const equipment = (oracleText: string) =>
    probe("Artifact — Equipment", oracleText);
const sorcery = (oracleText: string) => probe("Sorcery", oracleText);

describe("'Cloak' effect clause — golden (CR 701.58a, issue #11962)", () => {
    it("Cryptic Coat: cloak, then attach this Equipment to it", () => {
        expect(compileCard(CRYPTIC_COAT).state).toBe("ready");
        expect(sortKeys(compiled(CRYPTIC_COAT))).toEqual(
            sortKeys({
                name: "Cryptic Coat",
                types: ["Artifact"],
                subtypes: ["Equipment"],
                manaCost: { X: 2, U: 1 },
                oracleText: CRYPTIC_COAT.oracleText,
                activatedAbilities: [
                    {
                        id: "cryptic-coat-ability",
                        oracleText:
                            "{1}{U}: Return this Equipment to its owner's hand.",
                        cost: { mana: { X: 1, U: 1 } },
                        useStack: true,
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$source" },
                                to: "hand",
                            },
                        ],
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "cryptic-coat-trigger",
                        oracleText:
                            "When this Equipment enters, cloak the top card of your library, then attach this Equipment to it.",
                        head: { kind: "entered", scope: "self" },
                        effects: [
                            {
                                op: "cloak",
                                player: "controller",
                                bind: "$cloaked1",
                            },
                            { op: "attach", target: { ref: "$cloaked1" } },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "host",
                        power: 1,
                        toughness: 0,
                    },
                    {
                        kind: "keyword-grant",
                        appliesTo: "host",
                        keyword: "unblockable",
                    },
                ],
            })
        );
    });
});

describe("'Cloak' effect clause — lowering (CR 701.58a, issue #11962)", () => {
    it("a cloak nothing reads back carries no binding", () => {
        expect(
            compiled(sorcery(`Cloak the top card of your library. ${REMINDER}`))
                .effects
        ).toEqual([{ op: "cloak", player: "controller" }]);
    });
});

describe("'Cloak' effect clause — refusals (CR 701.58a, issue #11962)", () => {
    it("refuses a cloak of several cards (CR 701.58e — one at a time)", () => {
        expect(
            refused(sorcery("Cloak the top two cards of your library."))
        ).toBe(true);
    });

    it("refuses a cloak of another player's library", () => {
        expect(
            refused(sorcery("Cloak the top card of target player's library."))
        ).toBe(true);
    });

    it("refuses a cloak from hand", () => {
        expect(refused(sorcery("Cloak a card from your hand."))).toBe(true);
    });

    it("refuses an 'it' behind a cloak that is not the Equipment's attach", () => {
        // CR 608.2c — on an enters trigger "it" could be misread as the
        // source; the cloaked permanent is named by the attach alone.
        expect(
            refused(
                probe(
                    "Creature — Rogue",
                    "When this creature enters, cloak the top card of your library, then put a +1/+1 counter on it."
                )
            )
        ).toBe(true);
    });

    it("refuses 'attach this Equipment to it' with no cloak before it", () => {
        expect(
            refused(
                equipment(
                    "When this Equipment enters, attach this Equipment to it."
                )
            )
        ).toBe(true);
    });

    it("refuses the attach on a source that is not an Equipment (CR 301.5)", () => {
        expect(
            refused(
                probe(
                    "Creature — Rogue",
                    "When this creature enters, cloak the top card of your library, then attach this Equipment to it."
                )
            )
        ).toBe(true);
    });

    it("refuses an equipped-host evasion beyond the bare 'can't be blocked'", () => {
        expect(
            refused(
                equipment(
                    "Equipped creature gets +1/+0 and can't be blocked except by two or more creatures."
                )
            )
        ).toBe(true);
    });
});
