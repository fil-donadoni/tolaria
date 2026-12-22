// "Land creatures you control …" as a static subject (CR 205.2b, issue
// #14010): the conjunction of two card types, which `types` (an OR over its
// list) cannot say.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const LAND_CREATURES = {
    types: ["Creature"],
    requireTypes: ["Land"],
    controllerRelation: "you",
};

describe("the land-creature static subject (CR 205.2b)", () => {
    it("carries a keyword grant (Toph, Greatest Earthbender)", () => {
        const outcome = compileCard(
            oracleCard({
                oracleText: "Land creatures you control have double strike.",
            })
        );
        expect(outcome).toMatchObject({
            state: "ready",
            definition: {
                compiledStaticEffects: [
                    {
                        kind: "keyword-grant",
                        filter: LAND_CREATURES,
                        keyword: "double strike",
                    },
                ],
            },
        });
    });

    it("carries a power/toughness bonus (Blossoming Tortoise)", () => {
        const outcome = compileCard(
            oracleCard({ oracleText: "Land creatures you control get +1/+1." })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.compiledStaticEffects).toEqual([
            expect.objectContaining({
                filter: LAND_CREATURES,
                power: 1,
                toughness: 1,
            }),
        ]);
    });

    it("a plain creature subject states no conjunction", () => {
        const outcome = compileCard(
            oracleCard({ oracleText: "Creatures you control have flying." })
        );
        expect(JSON.stringify(outcome)).not.toContain("requireTypes");
    });

    it.each([
        "Artifact creatures you control have double strike.",
        "Land artifacts you control have double strike.",
    ])("refuses the unclaimed pair: %s", (oracleText) => {
        expect(compileCard(oracleCard({ oracleText })).state).toBe("unparsed");
    });
});
