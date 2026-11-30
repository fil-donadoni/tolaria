// "As this land enters, you may behold a Jace. If you don't, this land enters
// tapped" (CR 701.4a behold, in the CR 614.12 / 614.12a entry-choice slot,
// issue #10531) — Theorist's Sanctum. Lowered to the same data field the
// shockland's pay-choice uses, `entersTappedUnlessPay`, with the may-pay-only
// behold leg (`MayPayLegs.behold`) that `gre/playLand.ts` offers and
// `gre/behold.ts` settles.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const LINE =
    "As this land enters, you may behold a Jace. If you don't, this land enters tapped.";

const ctx = parseContext();

function refusal(line: string): string {
    const parsed = staticSlot.run(line, ctx);
    expect(parsed.ok, `expected "${line}" to be REFUSED`).toBe(false);
    return parsed.ok ? "" : parsed.reason;
}

/** The real corpus row (data/oracle-corpus.json.gz), reminder text included. */
function theoristsSanctum() {
    return oracleCard({
        name: "Theorist's Sanctum",
        manaCost: "",
        typeLine: "Land — Island",
        oracleText:
            "({T}: Add {U}.)\n" +
            `${LINE} (To behold a Jace, choose a Jace you control or reveal a Jace card from your hand.)\n` +
            "{2}{U}, {T}: Empower Jace 2.",
        power: undefined,
        toughness: undefined,
    });
}

describe("enters tapped unless you behold (CR 701.4a / 614.12)", () => {
    it("reads the printed line into the behold IR — a planeswalker type (CR 205.3j)", () => {
        const parsed = staticSlot.run(LINE, ctx);
        expect(parsed.ok).toBe(true);
        if (parsed.ok)
            expect(parsed.value).toEqual({
                kind: "static",
                clause: {
                    kind: "enters-tapped-unless-behold",
                    filter: { subtypes: ["Jace"] },
                },
            });
    });

    it("golden — Theorist's Sanctum compiles to the behold entry choice", () => {
        const outcome = compileCard(theoristsSanctum());
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.state).toBe("ready");
        expect(outcome.definition.entersTappedUnlessPay).toEqual({
            behold: { filter: { subtypes: ["Jace"] }, count: 1 },
        });
        expect(outcome.definition.entersTapped).toBeUndefined();
    });

    it("reads the shockland's own `it` as this permanent too", () => {
        const parsed = staticSlot.run(
            LINE.replace("this land enters tapped", "it enters tapped"),
            ctx
        );
        expect(parsed.ok).toBe(true);
    });

    it('REFUSES a count (Kindle the Inner Flame\'s "behold three Elementals")', () => {
        expect(
            refusal(
                "As this land enters, you may behold three Elementals. If you don't, this land enters tapped."
            )
        ).toBeTruthy();
    });

    it("REFUSES a word that is no subtype in CR 205.3", () => {
        expect(
            refusal(
                "As this land enters, you may behold a Zzyzx. If you don't, this land enters tapped."
            )
        ).toBeTruthy();
    });

    it("REFUSES a subject that is not this permanent", () => {
        expect(
            refusal(
                "As a creature enters, you may behold a Jace. If you don't, it enters tapped."
            )
        ).toBeTruthy();
        expect(
            refusal(
                "As this land enters, you may behold a Jace. If you don't, target creature enters tapped."
            )
        ).toBeTruthy();
    });

    it("REFUSES a trailing rider", () => {
        expect(
            refusal(
                "As this land enters, you may behold a Jace. If you don't, this land enters tapped and you lose 1 life."
            )
        ).toBeTruthy();
    });
});
