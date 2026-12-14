// An Infra Verdict on the receipt (issue #3644): `evaluateRun` renders a cell
// the machine cut short as an INFRA line — never PASS, never FAIL, never a
// whole-surface UNWALKED — carrying only its signature in the verdict block and
// its load and reason in the diagnostic block: an unproven cell is never
// green.
import { describe, expect, it } from "vitest";
import {
    diagnosticLines,
    evaluateRun,
    zeroReadings,
    type SurfaceWalk,
} from "../ui-gate/receipt.ts";

const SURFACES = ["lobby"];
const VIEWPORTS = ["390x844x3", "1440x900x2"];
const INFRA_WALK: SurfaceWalk = {
    surface: "lobby",
    status: "measured",
    measurements: [{ viewport: "1440x900x2", readings: zeroReadings() }],
    infra: [
        {
            viewport: "390x844x3",
            signature: "deployment",
            load: 23.44,
            reason: "the lobby offered neither Resume nor a selectable Deck Shelf tile",
        },
    ],
};

function evaluate(walk: SurfaceWalk): Evaluation {
    return evaluateRun({
        knownSurfaceIds: SURFACES,
        walks: [walk],
        definedSurfaceIds: SURFACES,
        viewportIds: VIEWPORTS,
        unwalked: [],
    });
}

describe("evaluateRun — an Infra Verdict cell", () => {
    const ev = evaluate(INFRA_WALK);

    it("renders an INFRA verdict line naming only the signature", () => {
        expect(ev.rows).toContainEqual({
            surface: "lobby",
            viewport: "390x844x3",
            verdict: "INFRA",
            detail: "deployment",
        });
    });

    it("carries the load and the reason into the diagnostic block", () => {
        expect(diagnosticLines(ev)).toContain(
            "infra    lobby                390x844x3    deployment, load 23.4 — the lobby offered neither Resume nor a selectable Deck Shelf tile"
        );
    });

    it("still measures the viewports the machine did not cut short", () => {
        expect(ev.rows.find((r) => r.viewport === "1440x900x2")?.verdict).toBe(
            "PASS"
        );
    });

    it("is never green: the run fails, and the surface is not counted as measured", () => {
        expect(ev.failures).toEqual([
            "lobby @ 390x844x3: INFRA — deployment, load 23.4 — the machine cut the walk short, so this cell is unproven",
        ]);
        expect(ev.measuredSurfaces).toBe(0);
    });
});
