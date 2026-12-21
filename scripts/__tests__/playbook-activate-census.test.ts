// `bun run playbook:activate-census` arguments (issues #13539, #13922): the
// store, the private experiment's picks file, the earlier store to split by.
import { describe, expect, it } from "vitest";
import { parsePlaybookActivateCensusArgs } from "../playbook-activate-census";

describe("playbook:activate-census arguments", () => {
    it("reads the store, the picks file and the earlier store", () => {
        expect(
            parsePlaybookActivateCensusArgs([
                "--store",
                "a.jsonl,b.jsonl",
                "--picks",
                "picks.json",
                "--earlier",
                "old.jsonl",
            ])
        ).toEqual({
            store: ["a.jsonl", "b.jsonl"],
            picks: "picks.json",
            earlier: ["old.jsonl"],
        });
    });

    it("needs a store; the picks and the earlier store are optional", () => {
        expect(parsePlaybookActivateCensusArgs(["--store", "a.jsonl"])).toEqual(
            {
                store: ["a.jsonl"],
                earlier: [],
            }
        );
        expect(() => parsePlaybookActivateCensusArgs([])).toThrow(
            /--store .* is required/
        );
        expect(() =>
            parsePlaybookActivateCensusArgs(["--store", "a", "--picks"])
        ).toThrow(/--picks needs a value/);
        expect(() =>
            parsePlaybookActivateCensusArgs(["--store", "a", "--seed", "1"])
        ).toThrow(/unknown argument --seed/);
    });
});
