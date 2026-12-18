// "If you control two or more other lands, this land enters tapped" (CR 614.1d,
// issue #11585) — the Adventures in the Forgotten Realms creature lands' entry
// clause. It is the contrapositive of the fast land's "… unless you control two
// or fewer other lands": a land entering tapped when the controller has N or
// more other lands is one entering tapped unless they control N-1 or fewer, so
// the rule reads the printed line into the SAME upper-bound controls IR
// (`atMost`, "other" kept as `excludeSource`) the fast lands lower to — no new
// engine field.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const LINE = "If you control two or more other lands, this land enters tapped.";
const CONDITION = {
    kind: "controls",
    filter: { types: ["Land"], excludeSource: true },
    atMost: 1,
};
const ctx = parseContext();

describe("enters tapped if you control N or more other lands (CR 614.1d)", () => {
    it("reads the printed line into the upper-bound controls IR", () => {
        const parsed = staticSlot.run(LINE, ctx);
        expect(parsed.ok).toBe(true);
        if (parsed.ok)
            expect(parsed.value).toEqual({
                kind: "static",
                clause: {
                    kind: "enters-tapped-unless-controls",
                    condition: CONDITION,
                },
            });
    });

    it("golden — Cave of the Frost Dragon compiles whole, the bound as data", () => {
        const oracleText = `${LINE}\n{T}: Add {W}.`;
        const outcome = compileCard(
            oracleCard({
                name: "Cave of the Frost Dragon",
                manaCost: "",
                typeLine: "Land",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.entersTappedUnlessControls).toEqual(
            CONDITION
        );
    });

    it.each([
        [
            "a count of one (no 'other' land a bound can exclude)",
            "If you control one or more other lands, this land enters tapped.",
        ],
        [
            "the bound without other",
            "If you control two or more lands, this land enters tapped.",
        ],
        [
            "another object",
            "If you control two or more other creatures, this land enters tapped.",
        ],
        [
            "another controller",
            "If an opponent controls two or more other lands, this land enters tapped.",
        ],
        [
            "a numeral bound",
            "If you control 2 or more other lands, this land enters tapped.",
        ],
        [
            "a different subject",
            "If you control two or more other lands, that land enters tapped.",
        ],
        [
            "a trailing rider",
            "If you control two or more other lands, this land enters tapped and you gain 1 life.",
        ],
    ])("REFUSES %s", (_label, line) => {
        expect(staticSlot.run(line, ctx).ok).toBe(false);
    });
});
