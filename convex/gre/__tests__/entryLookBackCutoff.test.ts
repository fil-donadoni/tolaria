// CR 603.10a / 400.7 — `lookBackEventsBeforeEntry`, the per-entry cutoff the
// trigger scan applies to one ordered event batch. Pure: the batch is built
// by hand, the answer is which look-back events each object may see.

import { describe, expect, it } from "vitest";
import type { GameEvent } from "../../cards/types";
import { lookBackEventsBeforeEntry } from "../entryLookBackCutoff";

const died = (id: string): GameEvent =>
    ({
        type: "CREATURE_DIED",
        creatureInstanceId: id,
        creatureControllerId: "p1",
        creatureOwnerId: "p1",
        creaturePower: 1,
        creatureToughness: 1,
        creatureTypes: ["Creature"],
        damagedBySources: [],
    }) as GameEvent;

const left = (id: string): GameEvent =>
    ({ type: "PERMANENT_LEFT", instanceId: id, toZone: "exile" }) as GameEvent;

const entered = (id: string): GameEvent =>
    ({ type: "PERMANENT_ENTERED", instanceId: id }) as GameEvent;

const sorted = (set: ReadonlySet<GameEvent> | undefined, batch: GameEvent[]) =>
    [...(set ?? [])].map((ev) => batch.indexOf(ev)).sort((a, b) => a - b);

describe("lookBackEventsBeforeEntry (CR 603.10a)", () => {
    it("a fresh entry after a death: the death is unseen, no earlier object saw it", () => {
        const batch = [died("cat"), entered("ajani")];
        const cut = lookBackEventsBeforeEntry(batch).get("ajani")!;
        expect(sorted(cut.unseen, batch)).toEqual([0]);
        expect(cut.oldObjectSees.size).toBe(0);
    });

    it("a death after the entry is not cut", () => {
        const batch = [entered("ajani"), died("cat")];
        expect(lookBackEventsBeforeEntry(batch).has("ajani")).toBe(false);
    });

    it("a flicker: the old object, on the battlefield at the batch start, keeps every look-back event up to the return", () => {
        // A mass flicker: the Wave and a Bear leave, the Wave returns.
        const batch = [
            died("cat"),
            left("wave"),
            left("bear"),
            entered("wave"),
        ];
        const cut = lookBackEventsBeforeEntry(batch).get("wave")!;
        expect(sorted(cut.unseen, batch)).toEqual([0, 1, 2]);
        expect(sorted(cut.oldObjectSees, batch)).toEqual([0, 1, 2]);
    });

    it("entered from nowhere, then flickered: the earlier object sees only from its own entry", () => {
        const batch = [
            died("cat"),
            entered("ajani"),
            died("cat2"),
            left("ajani"),
            entered("ajani"),
        ];
        const cut = lookBackEventsBeforeEntry(batch).get("ajani")!;
        expect(sorted(cut.unseen, batch)).toEqual([0, 2, 3]);
        expect(sorted(cut.oldObjectSees, batch)).toEqual([2, 3]);
    });

    it("died, returned, died again: the first object's events stay credited to an earlier object", () => {
        const batch = [died("cat"), died("x"), entered("x"), died("x")];
        const cut = lookBackEventsBeforeEntry(batch).get("x")!;
        expect(sorted(cut.unseen, batch)).toEqual([0, 1]);
        expect(sorted(cut.oldObjectSees, batch)).toEqual([0, 1]);
    });

    it("a batch with no look-back event cuts nothing", () => {
        expect(
            lookBackEventsBeforeEntry([entered("a"), entered("b")]).size
        ).toBe(0);
    });
});
