// `bun run playbook:rebuild` (ADR 0192, Consequences; issue #12725): a
// stored entries file read back with every entry's vectors recomputed from
// its position under the columns of this build — the judgement, the id and
// the order kept, a position that no longer rebuilds named and left out.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../convex/gre/ai/blade/registry";
import { withAdmittedCapabilities } from "../../convex/gre/ai/generatedVector/columns";
import { playbookEntryOf } from "../../convex/gre/ai/playbook/entry";
import type { PlaybookEntry } from "../../convex/gre/ai/playbook/types";
import { verdictFromScenario } from "../../convex/gre/ai/verdicts/registrySource";
import {
    parsePlaybookRebuildArgs,
    rebuildPlaybookEntries,
} from "../lib/playbook-rebuild";

const LANDS = [
    { goal: "in-graveyard.land", relation: "enabler" },
    { goal: "in-graveyard.land", relation: "payoff" },
] as const;

function storedEntry(label: string): PlaybookEntry {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === label);
    if (!scenario) throw new Error(`no blade entry "${label}"`);
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered)) throw new Error(`"${label}": no Verdict`);
    const out = playbookEntryOf(lowered.verdict, {
        source: { id: "owner", kind: "owner" },
        catalogueVersion: "before",
    });
    if (!("entry" in out)) throw new Error(`${label}: ${out.refused}`);
    // Through JSON, as an entry is stored.
    return JSON.parse(JSON.stringify(out.entry)) as PlaybookEntry;
}

// Zuran Orb sacrifices a land (an enabler), Titania pays the land off.
const ORB =
    "discriminating pair: activates Zuran Orb when Titania pays the land off (issue #2686)";

describe("playbook:rebuild — stored vectors recomputed (ADR 0192)", () => {
    it("an entry stored before a row was admitted gains its columns, and keeps everything else", () => {
        const stored = withAdmittedCapabilities([], () => storedEntry(ORB));
        expect(
            stored.vectors.position.some(([n]) => n.startsWith("cap."))
        ).toBe(false);
        const { entries, changed, refused } = withAdmittedCapabilities(
            LANDS,
            () => rebuildPlaybookEntries([stored], "after")
        );
        expect(refused).toEqual([]);
        expect(changed).toBe(1);
        const [rebuilt] = entries;
        expect(rebuilt.vectors.position).toContainEqual([
            "cap.in-graveyard.land.enabler.battlefield.self",
            1,
        ]);
        expect(rebuilt.catalogueVersion).toBe("after");
        const { vectors: _a, catalogueVersion: _b, ...kept } = rebuilt;
        const { vectors: _c, catalogueVersion: _d, ...was } = stored;
        expect(kept).toEqual(was);
        // The same columns: nothing to change.
        const again = withAdmittedCapabilities(LANDS, () =>
            rebuildPlaybookEntries(entries, "after")
        );
        expect(again.changed).toBe(0);
        expect(again.entries).toEqual(entries);
    });

    it("names a position that no longer rebuilds and leaves it out, the order of the rest kept", () => {
        const good = withAdmittedCapabilities([], () => storedEntry(ORB));
        const broken: PlaybookEntry = {
            ...good,
            id: "pb1-broken",
            position: {
                ...good.position,
                spec: {
                    ...good.position.spec,
                    cards: [
                        { name: "No Such Card", owner: "me", zone: "hand" },
                    ],
                },
            },
        };
        const out = withAdmittedCapabilities(LANDS, () =>
            rebuildPlaybookEntries([broken, good], "after")
        );
        expect(out.entries.map((e) => e.id)).toEqual([good.id]);
        expect(out.refused).toHaveLength(1);
        expect(out.refused[0].id).toBe("pb1-broken");
        expect(out.refused[0].reason).toMatch(/No Such Card/);
    });

    it("reads --store and --out, and refuses anything else by name", () => {
        expect(
            parsePlaybookRebuildArgs(["--store", "a.jsonl", "--out", "b.jsonl"])
        ).toEqual({ store: "a.jsonl", out: "b.jsonl" });
        expect(() => parsePlaybookRebuildArgs(["--out", "b.jsonl"])).toThrow(
            /--store/
        );
        expect(() => parsePlaybookRebuildArgs(["--store"])).toThrow(
            /--store needs a value/
        );
        expect(() =>
            parsePlaybookRebuildArgs(["--store", "a", "--nope", "x"])
        ).toThrow(/unknown flag --nope/);
    });
});
