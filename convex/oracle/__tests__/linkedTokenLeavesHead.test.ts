// "When the token leaves the battlefield" — the departure of the token this
// permanent created (CR 603.6c + CR 603.10a; ADR 0182 §3, issue #12812).
//
//  1. GOLDEN — the one accepted form, whole, beside the enters ability that
//     creates the token. Dance of Many, the one card printing the line, still
//     stops on its other two ("… a copy of target nontoken creature", "exile
//     the token"), so the fixture card carries the copy the grammar reads.
//  2. REFUSALS — the neighbouring wordings, and a card whose printed abilities
//     leave "the token" without the one referent the engine links
//     (`linkedTokenId`, which only a token COPY's creator stores).
//
// The engine half (which departures fire the expanded ability) is
// `cards/__tests__/linkedTokenLeavesHead.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import { oracleCard, parseContext } from "./oracle.fixture";

const CREATE =
    "When this creature enters, create a token that's a copy of this creature.";
const LEAVES =
    "When the token leaves the battlefield, sacrifice this creature.";

const compile = (oracleText: string) =>
    compileCard(oracleCard({ name: "Twin Bear", oracleText }));
const head = (span: string) => triggerHeadRule.run(span, parseContext());

describe("golden fixture (CR 603.6c, CR 603.10a)", () => {
    it("the token's departure compiles whole beside the copy that creates it", () => {
        const outcome = compile(`${CREATE}\n${LEAVES}`);
        expect(outcome.state).toBe("ready");
        const definition =
            outcome.state !== "unparsed" ? outcome.definition : undefined;
        expect(sortKeys(definition?.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "twin-bear-trigger",
                    oracleText: CREATE,
                    head: { kind: "entered", scope: "self" },
                    effects: [
                        {
                            op: "createTokenCopy",
                            source: { ref: "$source" },
                            controller: "controller",
                        },
                    ],
                },
                {
                    id: "twin-bear-trigger-2",
                    oracleText: LEAVES,
                    head: { kind: "left", scope: "linked-token" },
                    effects: [{ op: "sacrifice", target: { ref: "$source" } }],
                },
            ])
        );
    });
});

describe("refusals", () => {
    it("the neighbouring wordings: each names another object or another event", () => {
        for (const span of [
            // "that token" is a delayed trigger's antecedent (CR 603.7).
            "When that token leaves the battlefield",
            "When a token leaves the battlefield",
            "When the tokens leave the battlefield",
            "When the creature leaves the battlefield",
            "When the token dies",
            "When the token enters or leaves the battlefield",
            "When the token leaves the battlefield this turn",
        ])
            expect(head(span).ok, span).toBe(false);
    });

    it("'it' behind the head names no object the engine reads (CR 400.7)", () => {
        expect(
            compile(
                `${CREATE}\nWhen the token leaves the battlefield, put a +1/+1 counter on it.`
            ).state
        ).toBe("unparsed");
    });

    it("no ability of the card creates a token copy: 'the token' is linked to nothing", () => {
        expect(compile(LEAVES).state).toBe("unparsed");
        // `createToken` stores no link on its creator.
        expect(
            compile(
                `When this creature enters, create a 1/1 white Soldier creature token.\n${LEAVES}`
            ).state
        ).toBe("unparsed");
    });

    it("a granted ability's source is the grantee, which created no token", () => {
        const grant = `Creatures you control have "${LEAVES}"`;
        expect(compile(grant).state).toBe("unparsed");
        expect(compile(`${CREATE}\n${grant}`).state).toBe("unparsed");
    });

    it("more than one token: which one 'the token' names is unread", () => {
        expect(
            compile(
                `${CREATE}\nWhen this creature dies, create a 1/1 white Soldier creature token.\n${LEAVES}`
            ).state
        ).toBe("unparsed");
    });

    it("an ability that can create it again leaves several tokens to name", () => {
        expect(
            compile(
                `{3}, {T}: Create a token that's a copy of this creature.\n${LEAVES}`
            ).state
        ).toBe("unparsed");
    });
});
