// Every field the disposition tables call `lowered` comes back (ADR 0189,
// issue #12485): the specimens carry each of them with a value, and each
// position is lowered, stored and rebuilt. The cases are generated from the
// tables, so a row that claims what the builder does not do is red without
// anyone writing a test for it.

import { describe, expect, it } from "vitest";
import {
    CARD_STATE_DISPOSITIONS,
    COMBAT_STATE_DISPOSITIONS,
    GAME_STATE_DISPOSITIONS,
    PLAYER_STATE_DISPOSITIONS,
    STACK_ITEM_DISPOSITIONS,
} from "../loweringDispositions";
import { LOWERING_SPECIMENS } from "./fixtures/loweringSpecimens.fixture";
import { roundTripReport, type StateShape } from "./loweringRoundTrip.helper";

const TABLES: Record<StateShape, Readonly<Record<string, { kind: string }>>> = {
    game: GAME_STATE_DISPOSITIONS,
    player: PLAYER_STATE_DISPOSITIONS,
    card: CARD_STATE_DISPOSITIONS,
    stack: STACK_ITEM_DISPOSITIONS,
    combat: COMBAT_STATE_DISPOSITIONS,
};

const loweredRows = (shape: StateShape): string[] =>
    Object.entries(TABLES[shape])
        .filter(([, row]) => row.kind === "lowered")
        .map(([key]) => key);

/** Every specimen's verdict on every field it carries, built once. */
const reports = LOWERING_SPECIMENS.map(({ label, state }) => ({
    label,
    report: roundTripReport(state()),
}));

describe.each(Object.keys(TABLES) as StateShape[])(
    "a lowered %s field survives the round trip",
    (shape) => {
        it.each(loweredRows(shape))("%s", (key) => {
            const carriers = reports.filter(({ report }) =>
                report.has(`${shape}.${key}`)
            );
            expect(
                carriers.length,
                `no specimen carries ${shape}.${key}: add it to fixtures/loweringSpecimens.fixture.ts`
            ).toBeGreaterThan(0);
            expect(
                carriers.flatMap(({ label, report }) =>
                    report.get(`${shape}.${key}`)!.map((l) => `${label}: ${l}`)
                )
            ).toEqual([]);
        });
    }
);
