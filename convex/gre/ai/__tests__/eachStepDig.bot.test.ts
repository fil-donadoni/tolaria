// Standing each-step engines — the library to battlefield family (issue
// #5627, ADR 0151, PRD #5160).
//
// Oath of Druids fires on every player's upkeep (`phaseScope: "each"`,
// CR 603.2b): that player MAY reveal its library until a creature card, put
// it onto the battlefield and mill the rest — but only when an opponent
// controls more creatures than it does, or the trigger has no legal target
// and is removed from the stack (CR 603.3d). Before this slice the engine
// read nothing (issue #5575's read-nothing rule). It now reads per side: the
// expected creature off that side's library, less the milled prefix
// (`EachPlayerSide.digUnits`), taken only when that player gains by it
// (CR 603.5, `stepSideMayArm`), on the sides whose step meets the target
// condition (`stepTargetHolds`).
//
// Readings run through the PRODUCTION leaf (`permanentRealisedValue`,
// `cardValue` with the hand term's lens) over real registry definitions.
import { describe, expect, it } from "vitest";
import type { EffectOp } from "../../../cards/types";
import type { CardInstanceState, GameState } from "../../state";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import {
    cardValue,
    handLatentLens,
    permanentRealisedValue,
} from "../../evaluate";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { MAX_LATENT_SCRIPT_VALUE } from "../../cardValue";
import { isEachStepEngineScript } from "../opValuers";

import { getDefinition } from "../../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const forest = () => getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

// Registry seam (ADR 0114): the hand-written module is retired.
const oathOfDruids = () =>
    getDefinition("cf14de50-d123-400c-862e-2c95fd2aa23f");

const OATH = oathOfDruids().id;
const LAND = forest().id;
const BEAR = grizzlyBears().id;

interface Side {
    /** Grizzly Bears on the battlefield. */
    creatures: number;
    /** Grizzly Bears in the library, the rest Forests. */
    libraryCreatures: number;
    /** The library's size; twenty by default. */
    librarySize?: number;
    oath?: "board" | "hand";
}

function cards(
    pid: string,
    id: string,
    n: number,
    where: CardInstanceState["zone"]
): CardInstanceState[] {
    return Array.from({ length: n }, () =>
        makeInstance(id, { controllerId: pid, ownerId: pid, zone: where })
    );
}

/** p1 controls (or holds) Oath of Druids; each side controls three Forests
 *  and `creatures` Grizzly Bears, two Forests in hand. */
function board(own: Side, opp: Side): GameState {
    const side = (pid: string, s: Side) =>
        makePlayer(pid, {
            hand: [
                ...cards(pid, LAND, 2, "hand"),
                ...(s.oath === "hand" ? cards(pid, OATH, 1, "hand") : []),
            ],
            library: [
                ...cards(pid, BEAR, s.libraryCreatures, "library"),
                ...cards(
                    pid,
                    LAND,
                    (s.librarySize ?? 20) - s.libraryCreatures,
                    "library"
                ),
            ],
            battlefield: [
                ...(s.oath === "board"
                    ? cards(pid, OATH, 1, "battlefield")
                    : []),
                ...cards(pid, LAND, 3, "battlefield"),
                ...cards(pid, BEAR, s.creatures, "battlefield"),
            ],
        });
    return makeState({ players: [side("p1", own), side("p2", opp)] });
}

/** Oath of Druids' own worth on p1's board: its realised value minus the
 *  flat presence every permanent carries. */
function oathWorth(state: GameState): number {
    const oath = state.players[0].battlefield[0];
    return (
        permanentRealisedValue(state, oath) -
        DEFAULT_EVAL_WEIGHTS.permanentWeight
    );
}

describe("a standing each-step dig reads the board (issue #5627)", () => {
    it("Oath of Druids' script is one the Differential reads", () => {
        const script = oathOfDruids().triggeredAbilities![0].effects!;
        expect(isEachStepEngineScript(script)).toBe(true);
    });

    it("only a cost-free 'may' offered to the scoped player reads as that player's choice", () => {
        // The Oath's own script, varied one clause at a time: each variant
        // is no longer a "may" the scoped player decides for free, and is
        // fail-closed (read nothing, ADR 0151 §1).
        const script = oathOfDruids().triggeredAbilities![0].effects!;
        const [offer, arm] = script as [
            Extract<EffectOp, { op: "mayPay" }>,
            Extract<EffectOp, { op: "if" }>,
        ];
        const variants: [string, EffectOp[]][] = [
            ["a costed offer", [{ ...offer, cost: { life: 2 } }, arm]],
            [
                "an offer to the controller",
                [{ ...offer, player: "controller" }, arm],
            ],
            ["an arm with an else", [offer, { ...arm, else: arm.then }]],
            [
                "an arm reading another binding",
                [offer, { ...arm, predicate: { binding: "$other" } }],
            ],
            ["an arm with no offer", [arm]],
        ];
        for (const [name, variant] of variants) {
            expect(isEachStepEngineScript(variant), name).toBe(false);
        }
        expect(isEachStepEngineScript([offer]), "a bare offer").toBe(false);
    });

    it("only the side an opponent out-creatures digs: the sign is the controller's, flipped on the mirror", () => {
        // CR 603.3d — on the upkeep of the player with MORE creatures no
        // opponent controls more: no legal target, the trigger does nothing.
        const mine = board(
            { creatures: 0, libraryCreatures: 4, oath: "board" },
            { creatures: 2, libraryCreatures: 4 }
        );
        const theirs = board(
            { creatures: 2, libraryCreatures: 4, oath: "board" },
            { creatures: 0, libraryCreatures: 4 }
        );
        expect(oathWorth(mine)).toBeGreaterThan(0);
        expect(oathWorth(theirs)).toBeLessThan(0);
        expect(oathWorth(mine)).toBeCloseTo(-oathWorth(theirs), 6);
        for (const s of [mine, theirs]) {
            expect(Math.abs(oathWorth(s))).toBeLessThanOrEqual(
                MAX_LATENT_SCRIPT_VALUE
            );
        }
    });

    it("the side whose upkeep it is reads its own library: the better dig is worth more", () => {
        // A sweep of Bear densities in one sixty-card library, not a fixed
        // pair: where a given density lands between the CR 603.5 clamp (0)
        // and the `MAX_LATENT_SCRIPT_VALUE` bound moves with every refit of
        // the fitted weights (issue #9963: the `recursion` unit fell from
        // 136 to 101 and the one-Bear dig crossed into the clamp). What no
        // refit may move: more Bears, fewer Forests milled before the first,
        // so the worth never falls, never goes negative, never passes the
        // bound — and it RISES somewhere among libraries that all hold a
        // creature, i.e. the dig reads how deep the first one sits, not only
        // whether there is one.
        const densities = [1, 2, 4, 6, 10, 20, 40, 60];
        const worths = densities.map((libraryCreatures) =>
            oathWorth(
                board(
                    {
                        creatures: 0,
                        libraryCreatures,
                        librarySize: 60,
                        oath: "board",
                    },
                    { creatures: 2, libraryCreatures: 4 }
                )
            )
        );
        worths.forEach((worth, i) => {
            const at = `${densities[i]} Bears in sixty`;
            expect(worth, at).toBeGreaterThanOrEqual(0);
            expect(worth, at).toBeLessThanOrEqual(MAX_LATENT_SCRIPT_VALUE);
            if (i > 0)
                expect(worth, at).toBeGreaterThanOrEqual(worths[i - 1] - 1e-9);
        });
        expect(
            worths.some((worth, i) => i > 0 && worth > worths[i - 1] + 1e-6),
            `the worth reads the library: ${worths.join(", ")}`
        ).toBe(true);
    });

    it("a player with no creature in its library declines the 'may' (CR 603.5): the dig would mill it, and reads 0", () => {
        const empty = board(
            { creatures: 0, libraryCreatures: 0, oath: "board" },
            { creatures: 2, libraryCreatures: 4 }
        );
        expect(oathWorth(empty)).toBeCloseTo(0, 9);
    });

    it("equal creature counts: no side has a legal target, the engine reads a measured 0", () => {
        // Only p1's library holds creatures: without the CR 603.3d gate its
        // own dig would read alone, a gain.
        const even = board(
            { creatures: 1, libraryCreatures: 4, oath: "board" },
            { creatures: 1, libraryCreatures: 0 }
        );
        expect(oathWorth(even)).toBeCloseTo(0, 9);
    });

    it("at fraction 1 the hand reads the board Differential, a negative one reading 0", () => {
        const faces = (own: number, opp: number) => {
            const held = board(
                { creatures: own, libraryCreatures: 4, oath: "hand" },
                { creatures: opp, libraryCreatures: 4 }
            );
            const inHand = held.players[0].hand.find(
                (c) => String(c.card.id) === OATH
            )!;
            return {
                handFace: cardValue(
                    held,
                    inHand,
                    handLatentLens(held, "p1", inHand, {
                        ...DEFAULT_EVAL_WEIGHTS,
                        heldDifferentialFraction: 1,
                    })
                ),
                boardFace: oathWorth(
                    board(
                        { creatures: own, libraryCreatures: 4, oath: "board" },
                        { creatures: opp, libraryCreatures: 4 }
                    )
                ),
            };
        };
        const digs = faces(0, 2);
        expect(digs.handFace).toBeGreaterThan(0);
        expect(digs.handFace).toBeCloseTo(digs.boardFace, 6);
        const feeds = faces(2, 0);
        expect(feeds.handFace).toBe(0);
        expect(feeds.boardFace).toBeLessThan(0);
    });
});

describe("a library changed in place is read again, never from the last reading", () => {
    it("the same board object, its library rewritten between two readings, reads what a fresh copy of it reads", () => {
        // A search mutates one board object in place between evaluations (a
        // library revealed into, a permanent entering). The dig's per-card
        // worths are memoised for the leaf that asks; a memo keyed on the
        // board object handed the next evaluation the previous one's worths,
        // and a search's picks then hung on which reader asked first.
        const state = board(
            {
                creatures: 0,
                libraryCreatures: 1,
                librarySize: 60,
                oath: "board",
            },
            { creatures: 2, libraryCreatures: 4 }
        );
        const before = oathWorth(state);
        const library = state.players[0].library;
        const bear = library.find((c) => c.card.id === BEAR)!;
        for (let i = 0; i < library.length; i++) {
            library[i] = { ...bear, id: `${bear.id}-copy-${i}` };
        }
        const fresh = oathWorth(structuredClone(state));
        expect(fresh).not.toBeCloseTo(before, 6);
        expect(oathWorth(state)).toBeCloseTo(fresh, 9);
    });
});
